// filepath: src/features/settings/providers.config.ts

import { ProviderMeta } from './settings.types'

export const PROVIDERS: ProviderMeta[] = [
  {
    id: '9router',
    label: '9Router Gateway',
    endpoint: 'http://localhost:20128/v1',
    dynamicModels: true,
    models: ['anthropic/claude-3-7-sonnet', 'openai/gpt-4o', 'google/gemini-2.5-flash'],
    placeholderKey: 'Paste API Key 9Router di sini',
    description: 'Local gateway proxy untuk multiple AI models',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com',
    dynamicModels: true,
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-1.5-pro', 'gemini-1.5-flash'],
    placeholderKey: 'Paste Google Gemini API Key di sini',
    description: 'Layanan API langsung Google Gemini',
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1',
    dynamicModels: true,
    models: ['claude-3-7-sonnet-20250219', 'claude-3-5-sonnet-20241022', 'claude-3-5-haiku-20241022'],
    placeholderKey: 'Paste Anthropic API Key (sk-ant-...) di sini',
    description: 'Layanan API langsung Anthropic Claude',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    endpoint: 'https://api.openai.com/v1',
    dynamicModels: true,
    models: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    placeholderKey: 'Paste OpenAI API Key (sk-...) di sini',
    description: 'Layanan API langsung OpenAI',
  },
]
