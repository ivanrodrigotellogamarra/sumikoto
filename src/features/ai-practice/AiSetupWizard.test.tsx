import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiSetupWizard, type AiSetupWizardProps } from './AiSetupWizard';

function makeProps(overrides: Partial<AiSetupWizardProps> = {}): AiSetupWizardProps {
  return {
    setupTrack: 'gemini',
    draftConfig: {
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-2.5-flash',
    },
    showApiKey: false,
    availableModels: [],
    scanningLocal: false,
    localServers: [],
    detectedProvider: null,
    showAdvanced: false,
    loadingModels: false,
    testingConn: false,
    connStatus: null,
    onClose: vi.fn(),
    onSelectSetupTrack: vi.fn(),
    onDraftConfigChange: vi.fn(),
    onSetSetupTrack: vi.fn(),
    onSetDetectedProvider: vi.fn(),
    onSetConnStatus: vi.fn(),
    onToggleShowApiKey: vi.fn(),
    onPasteApiKey: vi.fn(),
    onScanLocal: vi.fn(),
    onToggleShowAdvanced: vi.fn(),
    onLoadModels: vi.fn(),
    onTestConnection: vi.fn(),
    onSaveConfig: vi.fn(),
    onSmartConnectKey: vi.fn(),
    onRefreshProviderModels: vi.fn(),
    onRemoveProviderKey: vi.fn(),
    onSelectProviderModel: vi.fn(),
    ...overrides,
  };
}

describe('AiSetupWizard', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playConfirm').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'playCancel').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'speakTextAsync').mockResolvedValue();
  });

  it('auto-detects provider from quick API key bar, submits detection, and handles footer actions', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AiSetupWizard {...props} />);

    const keyInput = screen.getByLabelText('Pega cualquier API Key');
    fireEvent.change(keyInput, { target: { value: 'sk-ant-test' } });
    expect(props.onSetDetectedProvider).toHaveBeenCalledWith('anthropic');
    expect(props.onSetSetupTrack).toHaveBeenCalledWith('other');

    await user.click(screen.getByRole('button', { name: 'Detectar y conectar' }));
    expect(props.onSmartConnectKey).toHaveBeenCalledWith('sk-ant-test');

    await user.click(screen.getByRole('button', { name: 'Mostrar clave' }));
    expect(props.onToggleShowApiKey).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Opciones avanzadas/ }));
    expect(props.onToggleShowAdvanced).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Probar conexión' }));
    expect(props.onTestConnection).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(props.onSaveConfig).toHaveBeenCalledTimes(1);
  });

  it('renders filter chips, auto-route pools, cloud groups, and local provider scanning', async () => {
    const user = userEvent.setup();
    const props = makeProps({
      setupTrack: 'local',
      draftConfig: {
        ...DEFAULT_AI_CONFIG,
        provider: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:7b',
        autoRouteEnabled: true,
        autoRoutePool: 'all',
      },
      localServers: [{ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434', models: ['qwen2.5:7b'] }],
    });
    render(<AiSetupWizard {...props} />);

    // Auto-route active badge and pools visible
    expect(screen.getByText('Adaptativo')).toBeInTheDocument();
    expect(screen.getByText('Nube (Gratis y De pago) + Locales')).toBeInTheDocument();

    // Filter chips
    const filterGroup = screen.getByRole('group', { name: 'Filtrar modelos IA' });
    await user.click(within(filterGroup).getByRole('button', { name: 'Locales' }));
    expect(screen.queryByRole('region', { name: 'Empresas en la nube' })).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('11434')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Buscar o conectar servidor Apple MLX/i }),
    );
    expect(props.onScanLocal).toHaveBeenCalledTimes(1);
  });

  it('renders Whisper tier buttons in setup wizard and updates draftConfig', async () => {
    const user = userEvent.setup();
    const onDraftConfigChange = vi.fn();
    render(
      <AiSetupWizard
        {...makeProps({
          draftConfig: {
            ...DEFAULT_AI_CONFIG,
            sttQuality: 'medium',
          },
          onDraftConfigChange,
        })}
      />,
    );

    const tierGroup = screen.getByRole('group', { name: /Nivel de Whisper/i });
    await user.click(within(tierGroup).getByRole('button', { name: 'Alto' }));
    expect(onDraftConfigChange).toHaveBeenCalledTimes(1);
    const updater = onDraftConfigChange.mock.calls[0][0] as (
      prev: typeof DEFAULT_AI_CONFIG,
    ) => typeof DEFAULT_AI_CONFIG;
    expect(updater({ ...DEFAULT_AI_CONFIG, sttQuality: 'medium' }).sttQuality).toBe('turbo');
  });

  it('renders active ribbon, indie company drawer, custom providers list, and custom STT card', async () => {
    const user = userEvent.setup();
    const onConnectCustomProvider = vi.fn();
    const onDraftConfigChange = vi.fn();
    render(
      <AiSetupWizard
        {...makeProps({
          draftConfig: {
            ...DEFAULT_AI_CONFIG,
            provider: 'custom',
            activeCustomProviderId: 'cerebras',
            model: 'llama-3.3-70b',
            customProviders: [
              {
                id: 'cerebras',
                name: 'Cerebras',
                baseUrl: 'https://api.cerebras.ai/v1',
                apiKey: 'csk-demo',
                pricingHint: 'free_tier',
                models: [{ id: 'llama-3.3-70b' }],
              },
            ],
            customSttModelPath: 'C:/models/whisper-tiny-es',
            customSttModelLabel: 'whisper-tiny-es',
            customSttModelTier: 'fast',
            customSttModelSizeMb: 145,
          },
          onConnectCustomProvider,
          onDraftConfigChange,
        })}
      />,
    );

    const ribbon = screen.getByLabelText('IA activa actualmente');
    expect(within(ribbon).getByText('Cerebras')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Empresas pequeñas y personalizadas' })).toBeInTheDocument();

    // Open indie company drawer and submit a custom domain
    await user.click(screen.getByRole('button', { name: /Empresa chica o IA no reconocida/i }));
    fireEvent.change(screen.getByLabelText('Dominio o URL de la empresa'), {
      target: { value: 'mi-ia.dev' },
    });
    await user.click(screen.getByRole('button', { name: 'Detectar empresa y modelos' }));
    expect(onConnectCustomProvider).toHaveBeenCalledWith('mi-ia.dev', '', undefined);

    // Custom STT tier badge + reset button
    expect(screen.getByText('Nivel detectado: Rápido')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Usar predeterminado' }));
    expect(onDraftConfigChange).toHaveBeenCalled();
    const updater = onDraftConfigChange.mock.calls[0][0] as (
      prev: typeof DEFAULT_AI_CONFIG,
    ) => typeof DEFAULT_AI_CONFIG;
    expect(updater({ ...DEFAULT_AI_CONFIG, customSttModelPath: 'C:/x' }).customSttModelPath).toBe(
      '',
    );
  });

  it('supports selecting any ASR model example chip (e.g. Qwen3-ASR 0.6B) and shows family badge', async () => {
    const user = userEvent.setup();
    const onDraftConfigChange = vi.fn();
    const { rerender } = render(
      <AiSetupWizard {...makeProps({ onDraftConfigChange })} />,
    );

    const exampleGroup = screen.getByRole('group', { name: 'Ejemplos de modelos ASR' });
    await user.click(within(exampleGroup).getByRole('button', { name: 'Qwen3-ASR 0.6B' }));
    expect(onDraftConfigChange).toHaveBeenCalled();
    const updater = onDraftConfigChange.mock.calls[0][0] as (
      prev: typeof DEFAULT_AI_CONFIG,
    ) => typeof DEFAULT_AI_CONFIG;
    const nextCfg = updater(DEFAULT_AI_CONFIG);
    expect(nextCfg.customSttModelPath).toBe('Qwen/Qwen3-ASR-0.6B');
    expect(nextCfg.customSttModelTier).toBe('medium');

    rerender(<AiSetupWizard {...makeProps({ draftConfig: nextCfg, onDraftConfigChange })} />);
    expect(screen.getByText('Qwen ASR')).toBeInTheDocument();
    expect(screen.getByText('Nivel detectado: Medio')).toBeInTheDocument();
  });
});
