output "arn" {
  description = "The topic ARN: pass it to each event-listener and to the emitters' environment."
  value       = aws_sns_topic.this.arn
}

output "name" {
  description = "The topic name."
  value       = aws_sns_topic.this.name
}
