import React from 'react';

export interface AiChatHeroProps {
  subtitleNode: React.ReactNode;
  composer: React.ReactNode;
  showConnectPill: boolean;
  onOpenConnectModal: () => void;
}

export const AiChatHero: React.FC<AiChatHeroProps> = ({
  subtitleNode,
  composer,
  showConnectPill,
  onOpenConnectModal,
}) => {
  return (
    <main className="ai-hero-center">
      <div className="ai-hero-heading-group">
        <h2 className="ai-hero-title">¿Por dónde empezamos?</h2>
        <p className="ai-hero-sub-ja" lang="ja">
          {subtitleNode}
        </p>
      </div>

      <div className="ai-composer-anchor is-hero">
        {composer}
        {showConnectPill ? (
          <div className="ai-mode-pills-row" aria-label="Conexión de IA">
            <button
              type="button"
              className="ai-mode-pill ai-hero-connect-pill"
              onClick={onOpenConnectModal}
            >
              Conectar IA →
            </button>
          </div>
        ) : null}
      </div>
    </main>
  );
};
