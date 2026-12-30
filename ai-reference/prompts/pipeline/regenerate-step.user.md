---
id: pipeline.regenerate-step.user
version: 2
owner: user
---

Dataset profile:
{{profile_json}}

{{error_context}}

Task: Generate Python preprocessing code for step type:
{{step_type}}

Required technique:
{{technique}}

{{#if existing_script}}
Existing Python code for this step:
```python
{{existing_script}}
```
Modify or update the existing code above according to the selected technique and supplied parameters while preserving data loading and pipeline integrity.
{{/if}}

{{label_transform_instruction}}

{{#if parameters}}
User-specified parameters:
{{parameters}}
Use these exact parameter values in your generated code.
{{/if}}

Generate the safest realistic transformation code for this exact dataset.
