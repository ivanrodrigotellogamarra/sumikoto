import React from 'react';
import { soundEngine } from '../../core/audio';
import type { AppOptions } from '../../types/app';
import { BookCurlCascade } from './BookCurlCascade';
import { AccessibilityLeftPage, AccessibilityRightPage } from './chapters/AccessibilityChapter';
import { AudioLeftPage, AudioRightPage } from './chapters/AudioChapter';
import { ControlsLeftPage, ControlsRightPage } from './chapters/ControlsChapter';
import { DifficultyLeftPage, DifficultyRightPage } from './chapters/DifficultyChapter';
import { PreferencesLeftPage, PreferencesRightPage } from './chapters/PreferencesChapter';
import { ScreenLeftPage, ScreenRightPage } from './chapters/ScreenChapter';
import { CHAPTERS, type ChapterId } from './optionsChapters';
import { useOptionsBook } from './useOptionsBook';

export type { ChapterId };

export interface OptionsModalProps {
  options: AppOptions;
  initialChapter?: ChapterId;
  onChange: (next: AppOptions) => void;
  onClose: () => void;
}

export const OptionsModal: React.FC<OptionsModalProps> = ({
  options,
  initialChapter,
  onChange,
  onClose,
}) => {
  const isPixel = options.visualTheme === 'pixel';
  const bookBg = isPixel
    ? './assets/pixel/bg_options_book.png'
    : './assets/sumie/bg_book_sumie.png';
  const bookDeskBackdrop = isPixel
    ? './assets/pixel/bg_options_book.png'
    : './assets/sumie/bg_menu_sumie.png';
  const pageLeftImg = isPixel
    ? './assets/pixel/book_page_left.png'
    : './assets/sumie/book_page_left_sumie.png';
  const pageRightImg = isPixel
    ? './assets/pixel/book_page_right.png'
    : './assets/sumie/book_page_right_sumie.png';

  const book = useOptionsBook({ options, initialChapter, onChange, onClose });

  const renderLeftPage = (idx: number, activeTabIdx: number, decorative = false) => {
    const ch = CHAPTERS[idx];
    return (
      <section
        className="book-page book-page-left"
        aria-label={decorative ? undefined : `Página ${ch.leftPage}`}
        aria-hidden={decorative ? true : undefined}
      >
        <div className="book-page-topbar is-left">
          <button
            type="button"
            className="book-ink-btn is-back"
            tabIndex={decorative ? -1 : undefined}
            onClick={() => {
              soundEngine.playCancel();
              onClose();
            }}
          >
            ← Atrás
          </button>

          <div className="book-bookmarks" role="tablist" aria-label="Apartados I a III">
            {CHAPTERS.slice(0, 3).map((tabCh, tabIdx) => (
              <button
                key={tabCh.id}
                type="button"
                role="tab"
                aria-selected={tabIdx === activeTabIdx}
                tabIndex={decorative ? -1 : undefined}
                className={`book-tab ${tabIdx === activeTabIdx ? 'is-active' : ''}`}
                onClick={() => book.goToChapter(tabIdx)}
              >
                <span className="book-tab-roman">{tabCh.roman}</span>
                <span>{tabCh.label}</span>
              </button>
            ))}
          </div>
        </div>

        <header className="book-chapter-head">
          <span className="book-chapter-kicker">Apartado {ch.roman}</span>
          <h2 className="book-chapter-title">{ch.label.toUpperCase()}</h2>
        </header>

        <div className="book-page-content">
          {ch.id === 'audio' ? <AudioLeftPage options={options} onUpdate={book.update} /> : null}
          {ch.id === 'controls' ? (
            <ControlsLeftPage
              options={options}
              decorative={decorative}
              controlsSubTab={book.controlsSubTab}
              hasTestInk={book.hasTestInk}
              lastTestPressure={book.lastTestPressure}
              testCanvasRef={book.testCanvasRef}
              onUpdate={book.update}
              onSelectSubTab={(tab) => {
                soundEngine.playHover();
                book.setCapturingKey(null);
                book.setCapturingTabletSlot(null);
                book.setControlsSubTab(tab);
              }}
              onClearTestCanvas={book.clearTestCanvas}
              onTestPointerDown={book.handleTestPointerDown}
              onTestPointerMove={book.handleTestPointerMove}
              onTestPointerEnd={book.handleTestPointerEnd}
            />
          ) : null}
          {ch.id === 'difficulty' ? (
            <DifficultyLeftPage options={options} onUpdate={book.update} />
          ) : null}
          {ch.id === 'accessibility' ? (
            <AccessibilityLeftPage options={options} onUpdate={book.update} />
          ) : null}
          {ch.id === 'screen' ? <ScreenLeftPage options={options} onUpdate={book.update} /> : null}
          {ch.id === 'preferences' ? (
            <PreferencesLeftPage
              options={options}
              decorative={decorative}
              onUpdate={book.update}
              onJumpToTabletControls={() => {
                book.setControlsSubTab('tablet');
                book.goToChapter(1);
              }}
            />
          ) : null}
        </div>

        <footer className="book-page-footer">
          <button
            type="button"
            className="book-nav-btn"
            tabIndex={decorative ? -1 : undefined}
            disabled={idx === 0}
            onClick={() => book.goToChapter(idx - 1)}
          >
            ← Anterior
          </button>
          <span className="book-page-num">Pág. {ch.leftPage}</span>
        </footer>
      </section>
    );
  };

  const renderRightPage = (idx: number, activeTabIdx: number, decorative = false) => {
    const ch = CHAPTERS[idx];
    return (
      <section
        className="book-page book-page-right"
        aria-label={decorative ? undefined : `Página ${ch.rightPage}`}
        aria-hidden={decorative ? true : undefined}
      >
        <div className="book-page-topbar is-right">
          <div className="book-bookmarks" role="tablist" aria-label="Apartados IV a VI">
            {CHAPTERS.slice(3).map((tabCh, i) => {
              const tabIdx = i + 3;
              return (
                <button
                  key={tabCh.id}
                  type="button"
                  role="tab"
                  aria-selected={tabIdx === activeTabIdx}
                  tabIndex={decorative ? -1 : undefined}
                  className={`book-tab ${tabIdx === activeTabIdx ? 'is-active' : ''}`}
                  onClick={() => book.goToChapter(tabIdx)}
                >
                  <span className="book-tab-roman">{tabCh.roman}</span>
                  <span>{tabCh.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="book-page-content book-right-body">
          {ch.id === 'audio' ? <AudioRightPage options={options} onChange={onChange} /> : null}
          {ch.id === 'controls' ? (
            <ControlsRightPage
              options={options}
              controlsSubTab={book.controlsSubTab}
              capturingKey={book.capturingKey}
              capturingTabletSlot={book.capturingTabletSlot}
              onUpdate={book.update}
              onChange={onChange}
              onSetCapturingKey={book.setCapturingKey}
              onSetCapturingTabletSlot={book.setCapturingTabletSlot}
              onClearTabletBinding={book.clearTabletBinding}
            />
          ) : null}
          {ch.id === 'difficulty' ? (
            <DifficultyRightPage options={options} onUpdate={book.update} />
          ) : null}
          {ch.id === 'accessibility' ? (
            <AccessibilityRightPage options={options} onUpdate={book.update} />
          ) : null}
          {ch.id === 'screen' ? <ScreenRightPage options={options} onUpdate={book.update} /> : null}
          {ch.id === 'preferences' ? (
            <PreferencesRightPage options={options} onUpdate={book.update} onChange={onChange} />
          ) : null}
        </div>

        <footer className="book-page-footer book-footer-right">
          <span className="book-page-num">Pág. {ch.rightPage}</span>
          <button
            type="button"
            className="book-nav-btn"
            tabIndex={decorative ? -1 : undefined}
            disabled={idx === CHAPTERS.length - 1}
            onClick={() => book.goToChapter(idx + 1)}
          >
            Siguiente →
          </button>
        </footer>
      </section>
    );
  };

  return (
    <div
      className="book-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Libro de Opciones de SUMIKOTO"
    >
      <img src={bookDeskBackdrop} alt="" className="book-desk-backdrop" draggable={false} />
      <img src={bookBg} alt="" className="book-bg" draggable={false} />

      <div className="book-paper-stage">
        <div className="book-spread-full">
          <div className="book-sheet-inner is-left">
            {renderLeftPage(book.baseLeftIdx, book.activeTabIdx, false)}
          </div>
          <div className="book-sheet-inner is-right">
            {renderRightPage(book.baseRightIdx, book.activeTabIdx, false)}
          </div>
        </div>

        {book.cascade ? (
          <BookCurlCascade
            cascade={book.cascade}
            pageLeftImg={pageLeftImg}
            pageRightImg={pageRightImg}
            renderLeftPage={renderLeftPage}
            renderRightPage={renderRightPage}
          />
        ) : null}
      </div>
    </div>
  );
};
