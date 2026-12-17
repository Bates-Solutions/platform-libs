# event-topic

The platform events topic for one environment, shared by every tenant, with a
policy naming each role that may publish.

```hcl
module "platform_events_topic" {
  source              = "git::https://github.com/Bates-Solutions/platform-libs.git//terraform/event-topic?ref=platform-events-v1.0.0"
  name                = "${var.project}-${var.env}-platform-events"
  publisher_role_arns = [aws_iam_role.lambda_exec.arn, aws_iam_role.catalog_publisher.arn]
}
```

The named roles need no `sns:Publish` grant of their own; their functions
need the topic ARN in their environment.

The policy replaces SNS's default, which lets every principal in the account
publish. A same-account request needs only the identity policy or the
resource policy to allow it, so the Allow is not a boundary: another role in
the account can still publish if its own policy allows `sns:Publish` on the
topic (`sns:*` on `*`, say). Set `deny_unlisted_publishers = true` to deny
every other principal outright; it also blocks a person publishing a test
event by hand, so it is off by default. At least one role is required, since
with none SNS's default would stay. Either way the grant is per role, so
every function on a shared role can publish: a listener that acts without a
person in the loop must re-check the fact, not trust the event's `source`.

| Input                      |                                                |
| -------------------------- | ---------------------------------------------- |
| `name`                     | Topic name                                     |
| `publisher_role_arns`      | Roles allowed to publish (at least one)        |
| `deny_unlisted_publishers` | Deny Publish to everyone else. Default `false` |
| `tags`                     | Default `{}`                                   |

Outputs `arn` and `name`.
