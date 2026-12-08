import { OpenAICompatibleAdapter, type OpenAICompatibleConfig } from './openaiCompatible';

export class DeepSeekAdapter extends OpenAICompatibleAdapter {
  readonly providerId = 'deepseek' as const;
  readonly displayName = 'DeepSeek';
  protected readonly config: OpenAICompatibleConfig = {
    providerId: 'deepseek',
    displayName: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    modelsPath: '/models',
    chatPath: '/chat/completions',
  };
}
