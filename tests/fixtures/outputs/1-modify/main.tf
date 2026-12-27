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

output "added" {
  value = "hello"
}

output "secret" {
  value     = "bar"
  sensitive = true
}

output "marked_sensitive" {
  value     = "foo"
  sensitive = true
}

output "list" {
  value = ["a", "c"]
}

output "object" {
  value = { x = 1, nested = { y = 2, z = 4 } }
}

output "text" {
  value = <<-EOT
    first line
      - new item
    last line
  EOT
}
