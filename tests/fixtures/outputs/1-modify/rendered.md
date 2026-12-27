## 📝 Terraform Plan

**→ Resource Changes: 0 to create, 0 to update, 0 to re-create, 0 to delete, 0 ephemeral, 0 to import.**

### 📤 Outputs

<details><summary><code>added</code>, <code>list</code>, <code>object</code>, <code>removed</code>, <code>secret</code>, <code>text</code></summary>

```diff
+ added            = "hello"
! list             = [
      "a",
-     "b",
      "c",
  ]
! object           = {
!     nested = {
        ~ z = 3 -> 4
          # (1 unchanged attribute hidden)
      }
      # (1 unchanged attribute hidden)
  }
- removed          = "bye" -> null
! secret           = (sensitive value)
! text             = <<-EOT
      first line
-       - old item
+       - new item
      last line
  EOT
```

</details>