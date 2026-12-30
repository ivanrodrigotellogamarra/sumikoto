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
    ...overrides,
  };
}

describe('AiSetupWizard', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
    vi.spyOn(soundEngine, 'speakTextAsync').mockResolvedValue();
  });

  it('switches tracks, toggles key visibility, detects provider from API key, and handles footer actions', async () => {
    const user = userEvent.setup();
    const props = makeProps();
    render(<AiSetupWizard {...props} />);

    await user.click(screen.getByRole('radio', { name: /IA en tu PC/ }));
    expect(props.onSelectSetupTrack).toHaveBeenCalledWith('local');

    const keyInput = screen.getByPlaceholderText('AIza...');
    fireEvent.change(keyInput, { target: { value: 'sk-ant-test' } });
    expect(props.onSetDetectedProvider).toHaveBeenCalledWith('anthropic');
    expect(props.onSetSetupTrack).toHaveBeenCalledWith('other');

    await user.click(screen.getByRole('button', { name: 'Mostrar clave' }));
    expect(props.onToggleShowApiKey).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('switch'));
    expect(props.onDraftConfigChange).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Opciones avanzadas/ }));
    expect(props.onToggleShowAdvanced).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Probar conexión' }));
    expect(props.onTestConnection).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(props.onSaveConfig).toHaveBeenCalledTimes(1);
  });

  it('renders local track port input and triggers local scan', async () => {
    const user = userEvent.setup();
    const props = makeProps({
      setupTrack: 'local',
      draftConfig: {
        ...DEFAULT_AI_CONFIG,
        provider: 'ollama',
        baseUrl: 'http://127.0.0.1:11434',
        model: 'qwen2.5:7b',
      },
    });
    render(<AiSetupWizard {...props} />);

    expect(screen.getByDisplayValue('11434')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Buscar Ollama/ }));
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
});
