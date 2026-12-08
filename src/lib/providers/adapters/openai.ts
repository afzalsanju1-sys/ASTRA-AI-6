import { OpenAICompatibleAdapter, type OpenAICompatibleConfig } from './openaiCompatible';

export class OpenAIAdapter extends OpenAICompatibleAdapter {
  readonly providerId = 'openai' as const;
  readonly displayName = 'OpenAI';
  protected readonly config: OpenAICompatibleConfig = {
    providerId: 'openai',
    displayName: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    modelsPath: '/models',
    chatPath: '/chat/completions',
  };
}
