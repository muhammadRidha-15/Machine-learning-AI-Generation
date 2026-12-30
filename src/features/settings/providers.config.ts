// filepath: src/features/settings/providers.config.ts

import { ProviderMeta } from './settings.types'

export const PROVIDERS: ProviderMeta[] = [
  {
    id: '9router',
    label: '9Router Gateway',
    endpoint: 'http://localhost:20128/v1',
    dynamicModels: true,
    models: ['openai/gpt-4o', 'deepseek-chat', 'deepseek-reasoner'],
    placeholderKey: 'Paste API Key 9Router di sini',
    description: 'Local gateway proxy untuk multiple AI models',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/v1',
    dynamicModels: true,
    models: ['deepseek-chat', 'deepseek-reasoner'],
    placeholderKey: 'Paste DeepSeek API Key (sk-...) di sini',
    description: 'Layanan API langsung DeepSeek',
  },
  {
    id: 'openai',
    label: 'OpenAI Compatible',
    endpoint: 'https://api.openai.com/v1',
    dynamicModels: true,
    models: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
    placeholderKey: 'Paste API Key OpenAI Compatible (sk-...) di sini',
    description: 'Endpoint kompatibel OpenAI dengan Base URL kustom (default: API OpenAI)',
  },
]
