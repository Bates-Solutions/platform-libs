variable "name" {
  description = "The topic name, as the project names its resources, e.g. \"myproject-dev-platform-events\"."
  type        = string
}

variable "publisher_role_arns" {
  description = "IAM role ARNs the topic policy allows to publish. They need no sns:Publish grant of their own."
  type        = list(string)

  validation {
    condition     = length(var.publisher_role_arns) > 0
    error_message = "Name at least one publishing role: with none, SNS keeps its default policy, which lets every principal in the account publish."
  }
}

variable "deny_unlisted_publishers" {
  description = "Deny Publish to every principal not in publisher_role_arns, whatever its own policy allows. Off by default: it also blocks a person publishing a test event by hand."
  type        = bool
  default     = false
}

variable "tags" {
  description = "Tags for the topic."
  type        = map(string)
  default     = {}
}
