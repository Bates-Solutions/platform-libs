# One listener on the platform events topic: its own queue, so a slow or
# failing listener buffers and retries on its own without touching the others.
#
# The subscription filters on the `type` message attribute, so the listener
# only receives what it asked for and emitters never change. A message the
# listener fails `max_receive_count` times goes to the dead-letter queue, as
# does one SNS can't deliver to the queue (the subscription's redrive policy),
# and the dead-letter queue alarms.

locals {
  # Exact names, and prefixes for entries ending in "." (e.g. "market.").
  # Each entry is encoded on its own because an exact name is a string and a
  # prefix an object, which one HCL list can't hold.
  filter_types = [
    for t in var.event_types : endswith(t, ".") ? jsonencode({ prefix = t }) : jsonencode(t)
  ]
  filter_policy = (
    length(var.event_types) == 0 ? null :
    "{\"type\":[${join(",", local.filter_types)}]}"
  )

  # Senders other than the topic, e.g. a project queueing its own jobs in the
  # same envelope. Their messages skip the filter policy.
  extra_senders = [
    for arn in(length(var.extra_sender_role_arns) > 0 ? ["senders"] : []) : {
      Sid       = "AllowExtraSenders"
      Effect    = "Allow"
      Principal = { AWS = var.extra_sender_role_arns }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.this.arn
    }
  ]
}

resource "aws_sqs_queue" "dlq" {
  name                      = "${var.name}-dlq"
  message_retention_seconds = 1209600
  sqs_managed_sse_enabled   = true
  tags                      = var.tags
}

resource "aws_sqs_queue" "this" {
  name                       = var.name
  visibility_timeout_seconds = var.visibility_timeout_seconds
  message_retention_seconds  = var.message_retention_seconds
  sqs_managed_sse_enabled    = true
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq.arn
    maxReceiveCount     = var.max_receive_count
  })
  tags = var.tags
}

# Lets the topic, and any named extra sender, send. As with the topic, an
# Allow is not a boundary: a principal in the account whose own policy allows
# sqs:SendMessage on the queue can send too, which is why the parser checks
# every body it reads.
resource "aws_sqs_queue_policy" "this" {
  queue_url = aws_sqs_queue.this.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([{
      Sid       = "AllowPlatformEventsTopic"
      Effect    = "Allow"
      Principal = { Service = "sns.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.this.arn
      Condition = { ArnEquals = { "aws:SourceArn" = var.topic_arn } }
    }], local.extra_senders)
  })
}

# The subscription's redrive: a message SNS can't deliver to the queue is kept
# here, not dropped.
resource "aws_sqs_queue_policy" "dlq" {
  queue_url = aws_sqs_queue.dlq.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AllowPlatformEventsTopicRedrive"
      Effect    = "Allow"
      Principal = { Service = "sns.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.dlq.arn
      Condition = { ArnEquals = { "aws:SourceArn" = var.topic_arn } }
    }]
  })
}

resource "aws_sns_topic_subscription" "this" {
  # After the queue policy, or SNS's first deliveries are refused.
  depends_on = [aws_sqs_queue_policy.this, aws_sqs_queue_policy.dlq]

  topic_arn = var.topic_arn
  protocol  = "sqs"
  endpoint  = aws_sqs_queue.this.arn
  # The body is the envelope itself, as a direct sender would send it.
  raw_message_delivery = true
  filter_policy        = local.filter_policy
  filter_policy_scope  = local.filter_policy == null ? null : "MessageAttributes"
  redrive_policy       = jsonencode({ deadLetterTargetArn = aws_sqs_queue.dlq.arn })
}

# The consuming function's grant and event source. None for a queue read by
# hand (a tap).
resource "aws_iam_role_policy" "consume" {
  count = var.consumer == null ? 0 : 1

  name = "${var.name}-consume"
  role = var.consumer.role_name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "ConsumePlatformEvents"
      Effect   = "Allow"
      Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
      Resource = aws_sqs_queue.this.arn
    }]
  })
}

resource "aws_lambda_event_source_mapping" "this" {
  count = var.consumer == null ? 0 : 1
  # Lambda checks the role can read the queue when the mapping is created.
  depends_on = [aws_iam_role_policy.consume]

  event_source_arn = aws_sqs_queue.this.arn
  function_name    = var.consumer.function_arn
  batch_size       = var.consumer.batch_size
  # A failed event is retried on its own, not with its whole batch.
  function_response_types = ["ReportBatchItemFailures"]

  dynamic "scaling_config" {
    for_each = var.consumer.maximum_concurrency == null ? [] : [var.consumer.maximum_concurrency]
    content {
      maximum_concurrency = scaling_config.value
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "dlq" {
  alarm_name          = "${var.name}-dlq"
  alarm_description   = "A platform event failed the ${var.name} listener ${var.max_receive_count} times, or SNS could not deliver it. See the listener's logs, then redrive ${aws_sqs_queue.dlq.name}."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  dimensions          = { QueueName = aws_sqs_queue.dlq.name }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = var.alarm_topic_arn == null ? [] : [var.alarm_topic_arn]
  tags                = var.tags
}
