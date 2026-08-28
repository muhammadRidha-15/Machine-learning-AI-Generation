---
id: chat.apply-action.user
version: 3
owner: user
---

Dataset profile:
{{profile_json}}

Task: Generate Python preprocessing code for step type:
{{step_type}}

Required technique:
{{technique}}

{{#if instruction}}
User instruction / modification request:
{{instruction}}
{{/if}}

{{#if existing_script}}
Existing Python code for this step:
```python
{{existing_script}}
```
Modify or update the existing code above according to the user instruction while preserving data loading and pipeline integrity.
{{/if}}

{{#if parameters}}
User-specified parameters:
{{parameters}}
Use these exact parameter values in your generated code.
{{/if}}

Generate the safest realistic transformation code for this exact dataset.
