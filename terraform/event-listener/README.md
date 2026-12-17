# event-listener

One listener on the platform events topic: a queue and dead-letter queue (SSE
on), a subscription with raw message delivery, a filter on the `type` message
attribute and a redrive policy, queue policies letting only the topic (and any
named sender) send, an alarm when the dead-letter queue is not empty, and,
when `consumer` is set, the Lambda's event source (partial batch failures on)
and its receive grant.

```hcl
module "social_collector_events" {
  source      = "git::https://github.com/Bates-Solutions/platform-libs.git//terraform/event-listener?ref=platform-events-v1.0.0"
  name        = "${var.project}-${var.env}-social-collector"
  topic_arn   = module.platform_events_topic.arn
  event_types = ["retailer.added", "market.", "product.", "testimonial.approved"]

  consumer = {
    function_arn = aws_lambda_function.social_collector.arn
    role_name    = aws_iam_role.social_collector.name
  }

  alarm_topic_arn = aws_sns_topic.ops_alerts.arn
}
```

A queue read by hand (a tap for checking events in dev) leaves out `consumer`
and `event_types`.

| Input                        | Default           |                                                                           |
| ---------------------------- | ----------------- | ------------------------------------------------------------------------- |
| `name`                       |                   | Queue name; the dead-letter queue and alarm add `-dlq`                    |
| `topic_arn`                  |                   | From `event-topic`                                                        |
| `event_types`                | `[]` (all)        | Exact names, or prefixes ending in `.`                                    |
| `consumer`                   | `null`            | `{ function_arn, role_name, batch_size = 10, maximum_concurrency }`       |
| `visibility_timeout_seconds` | `180`             | Six times the function's timeout                                          |
| `message_retention_seconds`  | `345600` (4 days) |                                                                           |
| `max_receive_count`          | `5`               | Receives before the dead-letter queue                                     |
| `alarm_topic_arn`            | `null`            | Where the dead-letter alarm notifies                                      |
| `extra_sender_role_arns`     | `[]`              | Roles that may send to the queue directly; their messages skip the filter |
| `tags`                       | `{}`              |                                                                           |

Outputs `queue_arn`, `queue_url`, `dlq_arn`, `dlq_url`.

The grant goes on the role, so with a role shared by several functions they
all can read the queue.
