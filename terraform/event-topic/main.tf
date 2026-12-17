# The platform events topic: one per environment, shared by every tenant.
#
# The policy replaces SNS's default, which lets every principal in the
# account publish. A same-account request is allowed when either the identity
# policy or this policy allows it, so the named roles publish with no grant of
# their own, and another role in the account still can if its own policy
# allows sns:Publish on the topic (e.g. sns:* on *). The Allow alone is not a
# boundary: deny_unlisted_publishers adds one, a Deny for every other
# principal. Management actions (Subscribe, SetTopicAttributes) stay with the
# deploying role's identity policy, so the statements cover Publish alone.
resource "aws_sns_topic" "this" {
  name = var.name
  tags = var.tags
}

resource "aws_sns_topic_policy" "this" {
  arn = aws_sns_topic.this.arn

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([{
      Sid       = "AllowPlatformEventPublishers"
      Effect    = "Allow"
      Principal = { AWS = var.publisher_role_arns }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.this.arn
      }], var.deny_unlisted_publishers ? [{
      Sid       = "DenyUnlistedPublishers"
      Effect    = "Deny"
      Principal = { AWS = "*" }
      Action    = "sns:Publish"
      Resource  = aws_sns_topic.this.arn
      Condition = { ArnNotLike = { "aws:PrincipalArn" = var.publisher_role_arns } }
    }] : [])
  })
}
