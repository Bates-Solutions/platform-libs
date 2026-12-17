variable "name" {
  description = "The topic name, as the project names its resources, e.g. \"myproject-dev-platform-events\"."
  type        = string
}

variable "publisher_role_arns" {
  description = "IAM role ARNs allowed to publish. The roles still need their own sns:Publish grant on the topic."
  type        = list(string)

  validation {
    condition     = length(var.publisher_role_arns) > 0
    error_message = "Name at least one publishing role: with none, SNS keeps its default policy, which lets every principal in the account publish."
  }
}

variable "tags" {
  description = "Tags for the topic."
  type        = map(string)
  default     = {}
}
