import React from 'react';
import type {
  AppOptions,
  DisplayMode,
  ResolutionOption,
  SmallInterfaceBehavior,
  SmallInterfaceMode,
  TargetFps,
} from '../../../types/app';
import { BookSegmented, StatusDot } from '../OptionsBookControls';

export interface ScreenChapterPageProps {
  options: AppOptions;
  onUpdate: <K extends keyof AppOptions>(key: K, value: AppOptions[K]) => void;
}

export const ScreenLeftPage: React.FC<ScreenChapterPageProps> = ({ options, onUpdate }) => {
  const isDesktop = Boolean(window.sumikotoAPI?.isDesktop);
  return (
    <div className="book-controls-col">
      <BookSegmented<DisplayMode>
        label="Modo de pantalla"
        options={options}
        optionKey="displayMode"
        choices={[
          ['fullscreen', 'Pantalla completa'],
          ['borderless', 'Sin bordes'],
          ['windowed', 'Ventana'],
        ]}
        disabledValues={isDesktop ? undefined : ['borderless', 'windowed']}
        onUpdate={onUpdate}
      />
      <BookSegmented<ResolutionOption>
        label="Resolución"
        options={options}
        optionKey="resolution"
        choices={[
          ['1280x720', '1280×720'],
          ['1600x900', '1600×900'],
          ['1920x1080', '1920×1080'],
          ['2560x1440', '2560×1440'],
        ]}
        disabled={
          !isDesktop ||
          !(
            options.displayMode === 'windowed' ||
            (options.smallInterface !== 'none' &&
              options.smallInterfaceBehavior === 'borderless_fit')
          )
        }
        onUpdate={onUpdate}
      />
      <BookSegmented<TargetFps>
        label="Tasa de cuadros (FPS)"
        options={options}
        optionKey="targetFps"
        choices={[
          [30, '30'],
          [60, '60'],
          [90, '90'],
        ]}
        onUpdate={onUpdate}
      />
    </div>
  );
};

export const ScreenRightPage: React.FC<ScreenChapterPageProps> = ({ options, onUpdate }) => {
  const isDesktop = Boolean(window.sumikotoAPI?.isDesktop);
  return (
    <div className="book-controls-col">
      <BookSegmented<SmallInterfaceMode>
        label="Interfaz pequeña"
        options={options}
        optionKey="smallInterface"
        choices={[
          ['none', 'Ninguno'],
          ['16:9', '16:9'],
          ['4:3', '4:3'],
          ['5:4', '5:4'],
          ['16:10', '16:10'],
        ]}
        onUpdate={onUpdate}
      />
      <BookSegmented<SmallInterfaceBehavior>
        label="Al activar Interfaz pequeña"
        options={options}
        optionKey="smallInterfaceBehavior"
        choices={[
          ['keep_display', 'Mantener pantalla'],
          ['switch_windowed', 'Pasar a ventana'],
          ['borderless_fit', 'Sin bordes ajustado'],
        ]}
        disabled={!isDesktop || options.smallInterface === 'none'}
        onUpdate={onUpdate}
      />
      <label className="book-option-card">
        <div className="book-option-head">
          <span className="book-option-label">
            Brillo
            <StatusDot isActive />
          </span>
          <span className="book-slider-val">{options.brightness}%</span>
        </div>
        <input
          type="range"
          min={50}
          max={130}
          value={options.brightness}
          className="book-range"
          onChange={(e) => onUpdate('brightness', Number(e.target.value))}
        />
      </label>
      <div className="book-note-box">
        <strong>Nota de pantalla</strong>
        <p>
          {isDesktop ? (
            <>
              <strong>Sin bordes</strong> ocupa tu monitor sin barra de título.{' '}
              <strong>Ventana</strong> permite mover y redimensionar libremente la herramienta
              mientras estudias.
            </>
          ) : (
            <>
              Modo navegador: las opciones de <strong>ventana</strong>, <strong>sin bordes</strong>{' '}
              y <strong>resolución</strong> aplican solo en la app de escritorio (Electron). En
              navegador puedes usar <strong>Pantalla completa</strong>, <strong>FPS</strong>,
              encuadre de <strong>Interfaz pequeña</strong> y <strong>Brillo</strong>.
            </>
          )}
        </p>
      </div>
    </div>
  );
};
