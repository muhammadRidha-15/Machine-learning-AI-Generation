---
id: chat.apply-action.user
version: 2
owner: user
self_learning: true
---

Dataset profile:
{{profile_json}}

Task: Generate Python preprocessing code for step type:
{{step_type}}

Required technique:
{{technique}}

{{#if parameters}}
User-specified parameters:
{{parameters}}
Use these exact parameter values in your generated code.
{{/if}}

Generate the safest realistic transformation code for this exact dataset.
