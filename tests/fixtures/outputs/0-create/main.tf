terraform {
  backend "local" {
    path = "../.tfstate"
  }

  required_providers {
    local = {
      source = "hashicorp/local"
    }
  }
}

resource "local_file" "test" {
  filename = "../test.txt"
  content  = "foo"
}

output "file_id" {
  value = local_file.test.id
}

output "unchanged" {
  value = "same"
}

output "removed" {
  value = "bye"
}

output "secret" {
  value     = "foo"
  sensitive = true
}

output "marked_sensitive" {
  value = "foo"
}

output "list" {
  value = ["a", "b", "c"]
}

output "object" {
  value = { x = 1, nested = { y = 2, z = 3 } }
}

output "text" {
  value = <<-EOT
    first line
      - old item
    last line
  EOT
}
