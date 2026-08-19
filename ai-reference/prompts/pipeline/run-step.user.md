---
id: pipeline.run-step.user
version: 2
owner: user
self_learning: true
---

Dataset profile:
{{profile_json}}

Task: Generate Python preprocessing code for step type:
{{step_type}}
Technique: {{technique}}

{{#if parameters}}
User-configured parameters:
{{parameters}}
Use these exact parameter values in your generated code.
{{/if}}

Use the dataset profile to choose exact columns and a realistic implementation. Return JSON with explanation, code, and parameters array.
