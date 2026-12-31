import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soundEngine } from '../../core/audio';
import { DEFAULT_AI_CONFIG } from '../../core/storage';
import { AiModelSelector, AiPillComposer, type AiPillComposerProps } from './AiPillComposer';

function makeProps(overrides: Partial<AiPillComposerProps> = {}): AiPillComposerProps {
  return {
    isDocked: false,
    inputText: '',
    busy: false,
    aiReady: true,
    aiConfig: { ...DEFAULT_AI_CONFIG, provider: 'gemini', model: 'gemini-2.5-flash' },
    chatRecording: false,
    chatTranscribing: false,
    plusMenuOpen: false,
    plusSubmenuOpen: false,
    hasSubtitleLines: true,
    plusWrapRef: createRef<HTMLDivElement>(),
    chatInputRef: createRef<HTMLInputElement>(),
    modelSelectorNode: <button type="button">gemini-2.5-flash</button>,
    onInputChange: vi.fn(),
    onSubmit: vi.fn(),
    onTogglePlusMenu: vi.fn(),
    onSetPlusSubmenuOpen: vi.fn(),
    onQuickPrompt: vi.fn(),
    onCreateDeckFromSubtitles: vi.fn(),
    onDemoPreview: vi.fn(),
    onOpenConnectModal: vi.fn(),
    onSelectLanguageMode: vi.fn(),
    onSelectSttQuality: vi.fn(),
    onToggleWebSearch: vi.fn(),
    onToggleAutoTeachUnknown: vi.fn(),
    onToggleChatMic: vi.fn(),
    onOpenLiveCall: vi.fn(),
    ...overrides,
  };
}

describe('AiPillComposer & AiModelSelector', () => {
  beforeEach(() => {
    vi.spyOn(soundEngine, 'playHover').mockImplementation(() => {});
  });

  it('submits text when ready and disables submit when busy', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { rerender } = render(<AiPillComposer {...makeProps({ inputText: 'hola', onSubmit })} />);

    const sendBtn = screen.getByTitle('Enviar mensaje');
    await user.click(sendBtn);
    expect(onSubmit).toHaveBeenCalledTimes(1);

    rerender(<AiPillComposer {...makeProps({ inputText: 'hola', busy: true, onSubmit })} />);
    expect(screen.getByTitle('Enviar mensaje')).toBeDisabled();
  });

  it('opens quick actions popover and invokes mic / live call controls', async () => {
    const user = userEvent.setup();
    const props = makeProps({ plusMenuOpen: true });
    render(<AiPillComposer {...props} />);

    await user.click(screen.getByRole('menuitem', { name: /Enseñar 5 palabras nuevas/ }));
    expect(props.onQuickPrompt).toHaveBeenCalled();

    await user.click(screen.getByRole('menuitem', { name: /Crear mazo desde subtítulos/ }));
    expect(props.onCreateDeckFromSubtitles).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Dictar por micrófono' }));
    expect(props.onToggleChatMic).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Iniciar llamada en vivo' }));
    expect(props.onOpenLiveCall).toHaveBeenCalledTimes(1);
  });

  it('selects model and thinking level in AiModelSelector', async () => {
    const user = userEvent.setup();
    const onSelectModel = vi.fn();
    const onSelectThinkingLevel = vi.fn();
    render(
      <AiModelSelector
        direction="down"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          thinkingLevel: 'low',
        }}
        aiReady
        modelChoices={[
          { id: 'gemini-2.5-flash', label: '2.5-flash', desc: 'Equilibrado' },
          { id: 'gemini-2.5-pro', label: '2.5-pro', desc: 'Profundo' },
        ]}
        modelMenuOpen
        thinkingSubmenuOpen
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={onSelectModel}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={onSelectThinkingLevel}
        onToggleAutoRoute={vi.fn()}
        onOpenConnectModal={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('option', { name: /2.5-pro/ }));
    expect(onSelectModel).toHaveBeenCalledWith('gemini-2.5-pro');

    await user.click(screen.getByRole('menuitemradio', { name: /Ultra/ }));
    expect(onSelectThinkingLevel).toHaveBeenCalledWith('ultra');
  });

  it('filters long model lists inside scrollable listbox while keeping thinking and connect actions visible', async () => {
    const user = userEvent.setup();
    const manyModels = Array.from({ length: 12 }, (_, idx) => ({
      id: idx === 10 ? 'qwen/qwen4-35b-a3b' : `openrouter/model-${idx}`,
      label: idx === 10 ? 'qwen4-35b-a3b' : `model-${idx}`,
      desc: idx === 10 ? 'De pago · $0.02/$0.15 · Visión' : 'Gratis ($0)',
    }));

    render(
      <AiModelSelector
        direction="down"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'openrouter',
          model: manyModels[0].id,
          thinkingLevel: 'low',
        }}
        aiReady
        modelChoices={manyModels}
        modelMenuOpen
        thinkingSubmenuOpen={false}
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={vi.fn()}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onToggleAutoRoute={vi.fn()}
        onOpenConnectModal={vi.fn()}
      />,
    );

    const search = screen.getByLabelText('Filtrar modelo');
    const listbox = screen.getByRole('listbox', { name: 'Modelos disponibles' });
    expect(listbox.querySelectorAll('[role="option"]')).toHaveLength(12);
    expect(screen.getByRole('menuitem', { name: /Nivel de pensamiento/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Conectar IA y voz/ })).toBeInTheDocument();

    await user.type(search, 'qwen');
    expect(listbox.querySelectorAll('[role="option"]')).toHaveLength(1);
    expect(screen.getByRole('option', { name: /qwen4-35b-a3b/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Nivel de pensamiento/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Conectar IA y voz/ })).toBeInTheDocument();
  });

  it('toggles IA en Automático directly below Nivel de pensamiento inside AiModelSelector', async () => {
    const user = userEvent.setup();
    const onToggleAutoRoute = vi.fn();
    const { rerender } = render(
      <AiModelSelector
        direction="down"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'gemini',
          model: 'gemma-4-31b-it',
          autoRouteEnabled: false,
        }}
        aiReady
        modelChoices={[{ id: 'gemma-4-31b-it', label: 'gemma-4-31b-it', desc: 'Capa gratis' }]}
        modelMenuOpen
        thinkingSubmenuOpen={false}
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={vi.fn()}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onToggleAutoRoute={onToggleAutoRoute}
        onOpenConnectModal={vi.fn()}
      />,
    );

    const autoBtn = screen.getByRole('menuitemcheckbox', { name: /IA en Automático/ });
    expect(autoBtn).toHaveAttribute('aria-checked', 'false');
    expect(autoBtn).toHaveTextContent('Apagado');
    await user.click(autoBtn);
    expect(onToggleAutoRoute).toHaveBeenCalledTimes(1);

    rerender(
      <AiModelSelector
        direction="down"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'gemini',
          model: 'gemma-4-31b-it',
          autoRouteEnabled: true,
        }}
        aiReady
        modelChoices={[{ id: 'gemma-4-31b-it', label: 'gemma-4-31b-it', desc: 'Capa gratis' }]}
        modelMenuOpen
        thinkingSubmenuOpen={false}
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={vi.fn()}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onToggleAutoRoute={onToggleAutoRoute}
        onOpenConnectModal={vi.fn()}
      />,
    );

    const autoOnBtn = screen.getByRole('menuitemcheckbox', { name: /IA en Automático/ });
    expect(autoOnBtn).toHaveAttribute('aria-checked', 'true');
    expect(autoOnBtn).toHaveTextContent('Activo');
  });

  it('displays the resolved active Auto model inside the pill button with preferred-model tooltip', () => {
    const { rerender } = render(
      <AiModelSelector
        direction="up"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'gemini',
          model: 'gemma-4-31b-it',
          autoRouteEnabled: true,
        }}
        displayModelId="gemma-4-26b-a4b-it"
        aiReady
        modelChoices={[
          { id: 'gemma-4-31b-it', label: 'gemma-4-31b-it', desc: 'Capa gratis' },
          { id: 'gemma-4-26b-a4b-it', label: 'gemma-4-26b-a4b-it', desc: 'Capa gratis' },
        ]}
        modelMenuOpen={false}
        thinkingSubmenuOpen={false}
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={vi.fn()}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onToggleAutoRoute={vi.fn()}
        onOpenConnectModal={vi.fn()}
      />,
    );

    const pillBtn = screen.getByRole('button', { name: /Auto · gemma-4-26b-a4b-it/ });
    expect(pillBtn).toHaveAttribute('title', 'Auto usando: gemma-4-26b-a4b-it (preferido: gemma-4-31b-it)');

    rerender(
      <AiModelSelector
        direction="up"
        aiConfig={{
          ...DEFAULT_AI_CONFIG,
          provider: 'gemini',
          model: 'gemma-4-31b-it',
          autoRouteEnabled: false,
        }}
        displayModelId="gemma-4-31b-it"
        aiReady
        modelChoices={[
          { id: 'gemma-4-31b-it', label: 'gemma-4-31b-it', desc: 'Capa gratis' },
          { id: 'gemma-4-26b-a4b-it', label: 'gemma-4-26b-a4b-it', desc: 'Capa gratis' },
        ]}
        modelMenuOpen={false}
        thinkingSubmenuOpen={false}
        thinkingFlipLeft={false}
        modelWrapRef={createRef<HTMLDivElement>()}
        thinkingAnchorRef={createRef<HTMLDivElement>()}
        onToggleModelMenu={vi.fn()}
        onSelectModel={vi.fn()}
        onOpenThinkingSubmenu={vi.fn()}
        onCloseThinkingSubmenu={vi.fn()}
        onToggleThinkingSubmenu={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onToggleAutoRoute={vi.fn()}
        onOpenConnectModal={vi.fn()}
      />,
    );

    const manualPillBtn = screen.getByRole('button', { name: /gemma-4-31b-it/ });
    expect(manualPillBtn).not.toHaveTextContent('Auto ·');
    expect(manualPillBtn).toHaveAttribute('title', 'gemma-4-31b-it');
  });

  it('flips upward and clamps maxHeight when space below is tight so Conectar IA y voz stays visible (R-10)', () => {
    const wrapRef = createRef<HTMLDivElement>();
    const stage = document.createElement('div');
    stage.className = 'ai-main-stage';
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      bottom: 700,
      left: 0,
      right: 1200,
      width: 1200,
      height: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(stage);

    const origGetRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('ai-model-wrap')) {
        return {
          top: 460,
          bottom: 496,
          left: 700,
          right: 880,
          width: 180,
          height: 36,
          x: 700,
          y: 460,
          toJSON: () => ({}),
        };
      }
      return origGetRect.call(this);
    });

    try {
      const { container } = render(
        <AiModelSelector
          direction="down"
          aiConfig={{ ...DEFAULT_AI_CONFIG, provider: 'gemini', model: 'gemini-2.5-flash' }}
          aiReady
          modelChoices={[{ id: 'gemini-2.5-flash', label: 'gemini-2.5-flash', desc: 'Capa gratis' }]}
          modelMenuOpen
          thinkingSubmenuOpen={false}
          thinkingFlipLeft={false}
          modelWrapRef={wrapRef}
          thinkingAnchorRef={createRef<HTMLDivElement>()}
          onToggleModelMenu={vi.fn()}
          onSelectModel={vi.fn()}
          onOpenThinkingSubmenu={vi.fn()}
          onCloseThinkingSubmenu={vi.fn()}
          onToggleThinkingSubmenu={vi.fn()}
          onSelectThinkingLevel={vi.fn()}
          onToggleAutoRoute={vi.fn()}
          onOpenConnectModal={vi.fn()}
        />,
        { container: stage },
      );

      const popover = container.querySelector('.ai-model-popover') as HTMLElement | null;
      expect(popover).not.toBeNull();
      expect(popover?.classList.contains('is-up')).toBe(true);
      expect(popover?.style.maxHeight).toBe('446px');
      expect(screen.getByRole('button', { name: /Conectar IA y voz/ })).toBeInTheDocument();
    } finally {
      vi.restoreAllMocks();
      stage.remove();
    }
  });
});
