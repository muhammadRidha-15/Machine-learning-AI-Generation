---
id: pipeline.run-step.user
version: 3
owner: user
---

Dataset profile:
{{profile_json}}

{{runtime_state}}

Target Column (DO NOT DROP):
{{target_column}}

Previously Executed Steps History:
{{step_history}}

Task: Generate Python preprocessing code for step type:
{{step_type}}
Technique: {{technique}}

{{candidate_spec}}

{{label_transform_instruction}}

{{#if parameters}}
User-configured parameters:
{{parameters}}
Use these exact parameter values in your generated code.
{{/if}}

Use the dataset profile, target column, and execution history to choose exact columns and a realistic implementation. Ensure {{target_column}} remains in df after transformation (the `data_labeling` step is the one exception: it creates or updates {{target_column}} when it does not exist yet). Return JSON with explanation, code, and parameters array.
