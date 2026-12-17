# event-topic

The platform events topic for one environment, shared by every tenant, with a
policy naming each role that may publish.

```hcl
module "platform_events_topic" {
  source              = "git::https://github.com/Bates-Solutions/platform-libs.git//terraform/event-topic?ref=events-v1.0.0"
  name                = "${var.project}-${var.env}-platform-events"
  publisher_role_arns = [aws_iam_role.lambda_exec.arn, aws_iam_role.catalog_publisher.arn]
}
```

Each publishing role also needs its own `sns:Publish` grant on `module.platform_events_topic.arn`,
and its functions the topic ARN in their environment.

Why the policy: SNS's default topic policy lets every principal in the account
publish, and a same-account request needs only the identity policy or the
resource policy to allow it. Naming the publishers makes this policy the
boundary. At least one role is required, since with none SNS's default would
stay. The grant is per role, so every function on a shared role can publish:
a listener that acts without a person in the loop must re-check the fact, not
trust the event's `source`.

| Input                 |                                         |
| --------------------- | --------------------------------------- |
| `name`                | Topic name                              |
| `publisher_role_arns` | Roles allowed to publish (at least one) |
| `tags`                | Default `{}`                            |

Outputs `arn` and `name`.
