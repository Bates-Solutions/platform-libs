output "queue_arn" {
  description = "The listener's queue."
  value       = aws_sqs_queue.this.arn
}

output "queue_url" {
  description = "The listener's queue URL, e.g. for aws sqs receive-message."
  value       = aws_sqs_queue.this.url
}

output "dlq_arn" {
  description = "The dead-letter queue."
  value       = aws_sqs_queue.dlq.arn
}

output "dlq_url" {
  description = "The dead-letter queue URL, for a redrive."
  value       = aws_sqs_queue.dlq.url
}
