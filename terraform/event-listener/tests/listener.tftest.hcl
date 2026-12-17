# terraform test, against a mocked AWS provider: no credentials, nothing
# created. Run from the module directory: terraform init && terraform test.

mock_provider "aws" {}

variables {
  name      = "proj-dev-social-collector"
  topic_arn = "arn:aws:sns:ca-central-1:123456789012:proj-dev-platform-events"
}

run "filters_exact_names_and_prefixes" {
  variables {
    event_types = ["retailer.added", "market.", "testimonial.approved"]
  }

  assert {
    condition     = aws_sns_topic_subscription.this.filter_policy == "{\"type\":[\"retailer.added\",{\"prefix\":\"market.\"},\"testimonial.approved\"]}"
    error_message = "Wrong filter policy: ${coalesce(aws_sns_topic_subscription.this.filter_policy, "null")}"
  }

  assert {
    condition     = aws_sns_topic_subscription.this.filter_policy_scope == "MessageAttributes"
    error_message = "The filter must read the message attributes."
  }

  assert {
    condition     = aws_sns_topic_subscription.this.raw_message_delivery
    error_message = "The queue must receive the envelope itself."
  }

  assert {
    condition     = jsondecode(aws_sns_topic_subscription.this.redrive_policy).deadLetterTargetArn == aws_sqs_queue.dlq.arn
    error_message = "An undeliverable message must go to the dead-letter queue."
  }

  assert {
    condition     = jsondecode(aws_sqs_queue.this.redrive_policy).maxReceiveCount == 5 && jsondecode(aws_sqs_queue.this.redrive_policy).deadLetterTargetArn == aws_sqs_queue.dlq.arn
    error_message = "A message failed five times must go to the dead-letter queue."
  }
}

run "receives_every_type_when_none_are_named" {
  assert {
    condition     = aws_sns_topic_subscription.this.filter_policy == null
    error_message = "No event types means no filter."
  }
}

run "a_tap_has_no_consumer" {
  assert {
    condition     = length(aws_lambda_event_source_mapping.this) == 0 && length(aws_iam_role_policy.consume) == 0
    error_message = "A queue read by hand needs no event source or grant."
  }
}

run "a_consumer_gets_its_grant_and_event_source" {
  variables {
    consumer = {
      function_arn        = "arn:aws:lambda:ca-central-1:123456789012:function:proj-dev-social-collector"
      role_name           = "proj-dev-lambda-exec"
      maximum_concurrency = 2
    }
  }

  assert {
    condition     = aws_iam_role_policy.consume[0].role == "proj-dev-lambda-exec"
    error_message = "The grant must go on the consumer's role."
  }

  assert {
    condition = (
      jsondecode(aws_iam_role_policy.consume[0].policy).Statement[0].Resource == aws_sqs_queue.this.arn &&
      toset(jsondecode(aws_iam_role_policy.consume[0].policy).Statement[0].Action) == toset(["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"])
    )
    error_message = "The consumer may receive, delete and read attributes on its own queue only."
  }

  assert {
    condition     = aws_lambda_event_source_mapping.this[0].batch_size == 10 && contains(aws_lambda_event_source_mapping.this[0].function_response_types, "ReportBatchItemFailures")
    error_message = "The event source must report partial batch failures."
  }

  assert {
    condition     = aws_lambda_event_source_mapping.this[0].scaling_config[0].maximum_concurrency == 2
    error_message = "The concurrency cap must reach the event source."
  }
}

run "only_the_topic_sends_unless_others_are_named" {
  assert {
    condition = (
      length(jsondecode(aws_sqs_queue_policy.this.policy).Statement) == 1 &&
      jsondecode(aws_sqs_queue_policy.this.policy).Statement[0].Condition.ArnEquals["aws:SourceArn"] == var.topic_arn
    )
    error_message = "Only the topic may send to the queue."
  }

  assert {
    condition     = jsondecode(aws_sqs_queue_policy.dlq.policy).Statement[0].Condition.ArnEquals["aws:SourceArn"] == var.topic_arn
    error_message = "The topic must be able to redrive to the dead-letter queue."
  }
}

run "named_senders_may_send_directly" {
  variables {
    extra_sender_role_arns = ["arn:aws:iam::123456789012:role/proj-dev-jobs"]
  }

  assert {
    condition     = jsondecode(aws_sqs_queue_policy.this.policy).Statement[1].Principal.AWS == ["arn:aws:iam::123456789012:role/proj-dev-jobs"]
    error_message = "A named sender must be allowed to send."
  }
}

run "the_alarm_notifies_when_given_a_topic" {
  variables {
    alarm_topic_arn = "arn:aws:sns:ca-central-1:123456789012:proj-dev-ops-alerts"
  }

  assert {
    condition     = aws_cloudwatch_metric_alarm.dlq.alarm_actions == toset(["arn:aws:sns:ca-central-1:123456789012:proj-dev-ops-alerts"])
    error_message = "The dead-letter alarm must notify the alarm topic."
  }
}

run "refuses_an_empty_event_type" {
  command = plan

  variables {
    event_types = ["market.", ""]
  }

  expect_failures = [var.event_types]
}
