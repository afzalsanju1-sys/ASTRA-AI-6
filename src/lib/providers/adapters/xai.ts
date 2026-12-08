import { OpenAICompatibleAdapter, type OpenAICompatibleConfig } from './openaiCompatible';

export class XAIAdapter extends OpenAICompatibleAdapter {
  readonly providerId = 'xai' as const;
  readonly displayName = 'xAI (Grok)';
  protected readonly config: OpenAICompatibleConfig = {
    providerId: 'xai',
    displayName: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    modelsPath: '/models',
    chatPath: '/chat/completions',
  };
}
