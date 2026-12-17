# terraform test, against a mocked AWS provider: no credentials, nothing
# created. Run from the module directory: terraform init && terraform test.

mock_provider "aws" {
  # The topic policy checks the ARN it is given.
  mock_resource "aws_sns_topic" {
    defaults = {
      arn = "arn:aws:sns:ca-central-1:123456789012:proj-dev-platform-events"
    }
  }
}

variables {
  name = "proj-dev-platform-events"
}

run "only_the_named_roles_publish" {
  variables {
    publisher_role_arns = [
      "arn:aws:iam::123456789012:role/proj-dev-lambda-exec",
      "arn:aws:iam::123456789012:role/proj-dev-square-reader",
    ]
  }

  assert {
    condition     = aws_sns_topic.this.name == "proj-dev-platform-events"
    error_message = "The topic takes the name it is given."
  }

  assert {
    condition = (
      length(jsondecode(aws_sns_topic_policy.this.policy).Statement) == 1 &&
      jsondecode(aws_sns_topic_policy.this.policy).Statement[0].Action == "sns:Publish" &&
      tolist(jsondecode(aws_sns_topic_policy.this.policy).Statement[0].Principal.AWS) == var.publisher_role_arns
    )
    error_message = "The policy must allow Publish to the named roles and nothing else."
  }
}

run "denies_unlisted_publishers_when_asked" {
  variables {
    publisher_role_arns      = ["arn:aws:iam::123456789012:role/proj-dev-lambda-exec"]
    deny_unlisted_publishers = true
  }

  assert {
    condition = (
      length(jsondecode(aws_sns_topic_policy.this.policy).Statement) == 2 &&
      jsondecode(aws_sns_topic_policy.this.policy).Statement[1].Effect == "Deny" &&
      jsondecode(aws_sns_topic_policy.this.policy).Statement[1].Principal.AWS == "*" &&
      jsondecode(aws_sns_topic_policy.this.policy).Statement[1].Action == "sns:Publish" &&
      tolist(jsondecode(aws_sns_topic_policy.this.policy).Statement[1].Condition.ArnNotLike["aws:PrincipalArn"]) == var.publisher_role_arns
    )
    error_message = "The Deny must cover Publish for every principal but the named roles."
  }
}

run "refuses_no_publishers" {
  command = plan

  variables {
    publisher_role_arns = []
  }

  expect_failures = [var.publisher_role_arns]
}
