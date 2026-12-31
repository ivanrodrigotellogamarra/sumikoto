import React from 'react';
import { soundEngine } from '../../core/audio';
import type { MasteryStats, TimeSrsSummary } from '../../core/srs';

export interface ProfileSrsCardProps {
  srsStats: MasteryStats;
  timeSrs: TimeSrsSummary | null;
  kanaSessions: number;
  customDecksCount: number;
  confirmReset: boolean;
  confirmDelete: boolean;
  onSetConfirmReset: (val: boolean) => void;
  onSetConfirmDelete: (val: boolean) => void;
  onStartSrsReview: (dueWordIds: string[]) => Promise<void>;
  onExportBackup: () => void;
  onSyncBackup?: () => void;
  onResetProgress: () => Promise<void>;
  onDeleteProfile: () => Promise<void>;
}

export const ProfileSrsCard: React.FC<ProfileSrsCardProps> = ({
  srsStats,
  timeSrs,
  kanaSessions,
  customDecksCount,
  confirmReset,
  confirmDelete,
  onSetConfirmReset,
  onSetConfirmDelete,
  onStartSrsReview,
  onExportBackup,
  onSyncBackup,
  onResetProgress,
  onDeleteProfile,
}) => (
  <div className="profiles-srs-card">
    <div className="profiles-srs-head">
      <h4>Progreso y repaso SRS</h4>
      <span>
        Kana: {kanaSessions} sesiones · Mazos propios: {customDecksCount}
      </span>
    </div>

    <div className="srs-bar-track" aria-hidden="true">
      <span
        className="srs-bar-seg is-mastered"
        style={{
          width: `${(srsStats.mastered / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
        }}
      />
      <span
        className="srs-bar-seg is-learning"
        style={{
          width: `${(srsStats.learning / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
        }}
      />
      <span
        className="srs-bar-seg is-trouble"
        style={{
          width: `${(srsStats.trouble / Math.max(1, srsStats.totalPoolSize)) * 100}%`,
        }}
      />
    </div>

    <div className="srs-mini-stats">
      <span>
        <i className="srs-dot is-mastered" /> Dominadas: <strong>{srsStats.mastered}</strong>
      </span>
      <span>
        <i className="srs-dot is-learning" /> Aprendiendo: <strong>{srsStats.learning}</strong>
      </span>
      <span>
        <i className="srs-dot is-trouble" /> Dificultad: <strong>{srsStats.trouble}</strong>
      </span>
      <span>
        <i className="srs-dot is-unknown" /> Sin ver: <strong>{srsStats.unknown}</strong>
      </span>
    </div>

    <div className="profiles-danger-row">
      {timeSrs && timeSrs.dueCount > 0 ? (
        <button
          type="button"
          className="kotobako-ink-btn is-accent"
          onClick={async () => {
            soundEngine.playConfirm();
            await onStartSrsReview(timeSrs.dueIds);
          }}
        >
          Repasar SRS ({timeSrs.dueCount})
        </button>
      ) : (
        <span className="profiles-srs-clear">
          ✓{' '}
          {timeSrs && timeSrs.totalInTimeSrs > 0
            ? `SRS al día (${timeSrs.countdownLabel})`
            : '0 en Repaso SRS'}
        </span>
      )}

      <div className="profiles-manage-btns">
        <button type="button" className="kotobako-ink-btn is-mini" onClick={onExportBackup}>
          Exportar respaldo
        </button>
        {onSyncBackup ? (
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            title="Fusionar respaldo JSON de otra PC (Windows/macOS) en este perfil sin duplicarlo"
            onClick={onSyncBackup}
          >
            Sincronizar PC
          </button>
        ) : null}
        {confirmReset ? (
          <>
            <button
              type="button"
              className="kotobako-ink-btn is-mini is-danger"
              onClick={() => void onResetProgress()}
            >
              Confirmar reinicio
            </button>
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              onClick={() => onSetConfirmReset(false)}
            >
              Cancelar
            </button>
          </>
        ) : (
          <button
            type="button"
            className="kotobako-ink-btn is-mini"
            onClick={() => {
              onSetConfirmDelete(false);
              onSetConfirmReset(true);
            }}
          >
            Reiniciar progreso
          </button>
        )}

        {confirmDelete ? (
          <>
            <button
              type="button"
              className="kotobako-ink-btn is-mini is-danger"
              onClick={() => void onDeleteProfile()}
            >
              Eliminar definitivo
            </button>
            <button
              type="button"
              className="kotobako-ink-btn is-mini"
              onClick={() => onSetConfirmDelete(false)}
            >
              No
            </button>
          </>
        ) : (
          <button
            type="button"
            className="kotobako-ink-btn is-mini is-danger-outline"
            onClick={() => {
              onSetConfirmReset(false);
              onSetConfirmDelete(true);
            }}
          >
            Eliminar
          </button>
        )}
      </div>
    </div>
  </div>
);
