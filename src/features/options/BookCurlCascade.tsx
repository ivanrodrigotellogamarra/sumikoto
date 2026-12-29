import React from 'react';
import { CURL_SEGMENTS, type CurlSheetItem, type PageCascadeState } from './optionsChapters';

export interface BookCurlCascadeProps {
  cascade: PageCascadeState;
  pageLeftImg: string;
  pageRightImg: string;
  renderLeftPage: (idx: number, activeTabIdx: number, decorative?: boolean) => React.ReactNode;
  renderRightPage: (idx: number, activeTabIdx: number, decorative?: boolean) => React.ReactNode;
}

export const BookCurlCascade: React.FC<BookCurlCascadeProps> = ({
  cascade,
  pageLeftImg,
  pageRightImg,
  renderLeftPage,
  renderRightPage,
}) => {
  const renderFullSheetFace = (
    side: 'left' | 'right',
    chIdx: number,
    activeTabIdx: number,
    decorative: boolean,
  ) => (
    <div className={`book-full-sheet is-${side}`}>
      <img
        src={side === 'left' ? pageLeftImg : pageRightImg}
        alt=""
        className="book-sheet-paper-img"
        draggable={false}
      />
      <div className={`book-sheet-inner is-${side}`}>
        {side === 'left'
          ? renderLeftPage(chIdx, activeTabIdx, decorative)
          : renderRightPage(chIdx, activeTabIdx, decorative)}
      </div>
    </div>
  );

  const renderCurlBone = (
    k: number,
    sheet: CurlSheetItem,
    direction: 'forward' | 'backward',
  ): React.ReactNode => {
    if (k >= CURL_SEGMENTS) return null;
    const frontSide: 'left' | 'right' = direction === 'forward' ? 'right' : 'left';
    const backSide: 'left' | 'right' = direction === 'forward' ? 'left' : 'right';
    const frontSliceIdx = frontSide === 'right' ? k : CURL_SEGMENTS - 1 - k;
    const backSliceIdx = backSide === 'right' ? k : CURL_SEGMENTS - 1 - k;

    return (
      <div
        className={`book-curl-bone is-${direction} is-seg-${k}`}
        style={{
          animationDelay: `${sheet.delayMs}ms`,
          animationDuration: `${sheet.durationMs}ms`,
        }}
      >
        <div className={`book-curl-face is-front is-${frontSide}-side is-seg-${k}`}>
          <div className="book-curl-slice" style={{ left: `${-frontSliceIdx * 100}%` }}>
            {renderFullSheetFace(frontSide, sheet.frontChapterIdx, sheet.frontChapterIdx, true)}
          </div>
          <div
            className={`book-curl-light is-front is-${direction} is-seg-${k}`}
            style={{
              animationDelay: `${sheet.delayMs}ms`,
              animationDuration: `${sheet.durationMs}ms`,
            }}
          />
        </div>

        <div className={`book-curl-face is-back is-${backSide}-side is-seg-${k}`}>
          <div className="book-curl-slice" style={{ left: `${-backSliceIdx * 100}%` }}>
            {renderFullSheetFace(backSide, sheet.backChapterIdx, sheet.backChapterIdx, true)}
          </div>
          <div
            className={`book-curl-light is-back is-${direction} is-seg-${k}`}
            style={{
              animationDelay: `${sheet.delayMs}ms`,
              animationDuration: `${sheet.durationMs}ms`,
            }}
          />
        </div>

        {renderCurlBone(k + 1, sheet, direction)}
      </div>
    );
  };

  return (
    <div key={cascade.key} className="book-cascade-host" aria-hidden="true">
      {cascade.sheets.map((sheet) => (
        <div
          key={sheet.sheetIdx}
          className={`book-curl-layer is-sheet-${sheet.sheetIdx}`}
          style={{
            animationDelay: `${sheet.delayMs}ms`,
            animationDuration: `${sheet.durationMs}ms`,
          }}
        >
          <div
            className={`book-curl-cast is-${cascade.direction}`}
            style={{
              animationDelay: `${sheet.delayMs}ms`,
              animationDuration: `${sheet.durationMs}ms`,
            }}
          />
          <div className={`book-curl-anchor is-${cascade.direction}`}>
            {renderCurlBone(0, sheet, cascade.direction)}
          </div>
        </div>
      ))}
    </div>
  );
};
