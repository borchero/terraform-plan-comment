## 📝 Terraform Plan

**→ Resource Changes: 1 to create, 0 to update, 0 to re-create, 0 to delete, 0 ephemeral, 0 to import.**

### ✨ Create

<details><summary><code>local_file.test</code></summary>

```diff
+ content              = "foo"
+ content_base64sha256 = (known after apply)
+ content_base64sha512 = (known after apply)
+ content_md5          = (known after apply)
+ content_sha1         = (known after apply)
+ content_sha256       = (known after apply)
+ content_sha512       = (known after apply)
+ directory_permission = "0777"
+ file_permission      = "0777"
+ filename             = "../test.txt"
+ id                   = (known after apply)
```

</details>

### 📤 Outputs

<details><summary><code>file_id</code>, <code>list</code>, <code>marked_sensitive</code>, <code>object</code>, <code>removed</code>, <code>secret</code>, <code>text</code>, <code>unchanged</code></summary>

```diff
+ file_id          = (known after apply)
+ list             = [
+     "a",
+     "b",
+     "c",
  ]
+ marked_sensitive = "foo"
+ object           = {
+     nested = {
        + y = 2
        + z = 3
      }
+     x      = 1
  }
+ removed          = "bye"
+ secret           = (sensitive value)
+ text             = <<-EOT
      first line
        - old item
      last line
  EOT
+ unchanged        = "same"
```

</details>