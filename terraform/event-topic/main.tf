# The platform events topic: one per environment, shared by every tenant.
#
# The policy names each role that publishes. SNS gives a new topic a default
# policy allowing every principal in the account to publish, and a
# same-account request is allowed when either the identity policy or the
# resource policy allows it, so without this statement a publish grant scoped
# to this topic would not be the boundary it looks like. Naming the publishers
# here makes the topic policy the boundary. Management actions (Subscribe,
# SetTopicAttributes) stay with the deploying role's identity policy, so the
# statement covers Publish alone.
resource "aws_sns_topic" "this" {
  name = var.name
  tags = var.tags
}

resource "aws_sns_topic_policy" "this" {
  arn = aws_sns_topic.this.arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "AllowPlatformEventPublishers"
      Effect    = "Allow"
      Principal = { AWS = var.publisher_role_arns }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.this.arn
    }]
  })
}
