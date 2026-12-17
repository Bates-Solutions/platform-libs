variable "name" {
  description = "The queue name, as the project names its resources, e.g. \"myproject-dev-social-collector\". The dead-letter queue and the alarm add \"-dlq\"."
  type        = string
}

variable "topic_arn" {
  description = "The platform events topic, from event-topic."
  type        = string
}

variable "event_types" {
  description = "The event types to receive: exact names, or prefixes ending in \".\" (e.g. \"market.\"). Empty receives every type."
  type        = list(string)
  default     = []

  validation {
    condition     = alltrue([for t in var.event_types : length(t) > 0])
    error_message = "An event type can't be empty."
  }
}

variable "consumer" {
  description = <<-EOT
    The Lambda that reads the queue: its ARN, the name of its role (which gets
    the receive, delete and attributes grant), the batch size and an optional
    cap on concurrent pollers. Null for a queue read by hand.
  EOT
  type = object({
    function_arn        = string
    role_name           = string
    batch_size          = optional(number, 10)
    maximum_concurrency = optional(number)
  })
  default = null
}

variable "visibility_timeout_seconds" {
  description = "How long a received message stays hidden. Lambda advises six times the function's timeout; the default suits a 30 s function."
  type        = number
  default     = 180
}

variable "message_retention_seconds" {
  description = "How long an unread message is kept. Default 4 days."
  type        = number
  default     = 345600
}

variable "max_receive_count" {
  description = "Receives before a message moves to the dead-letter queue."
  type        = number
  default     = 5
}

variable "alarm_topic_arn" {
  description = "Where the dead-letter alarm notifies. Null for an alarm with no action."
  type        = string
  default     = null
}

variable "extra_sender_role_arns" {
  description = "Roles that may send to the queue directly, in the same envelope (their messages skip the filter policy)."
  type        = list(string)
  default     = []
}

variable "tags" {
  description = "Tags for the queues and the alarm."
  type        = map(string)
  default     = {}
}
