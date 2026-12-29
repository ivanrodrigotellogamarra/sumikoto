import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderFuriganaNodes } from './japaneseMarkup';

describe('renderFuriganaNodes', () => {
  it('renders ruby annotations by default (always mode)', () => {
    const { container } = render(
      <p>
        {renderFuriganaNodes('{水|みず}を{飲|の}む', {
          rubyClassName: 'test-ruby',
          rtClassName: 'test-rt',
        })}
      </p>,
    );

    const rubies = container.querySelectorAll('ruby');
    expect(rubies).toHaveLength(2);
    expect(rubies[0]).toHaveClass('test-ruby');
    expect(rubies[0]).not.toHaveAttribute('tabindex');
    expect(rubies[0].querySelector('rt')).toHaveClass('test-rt');
    expect(rubies[0].querySelector('rt')).toHaveTextContent('みず');
    expect(rubies[1].querySelector('rt')).toHaveTextContent('の');
  });

  it('adds tabIndex=0 only when mode is hover and interactiveHover is true', () => {
    const interactive = render(
      <p>{renderFuriganaNodes('{山|やま}', { mode: 'hover', interactiveHover: true })}</p>,
    );
    expect(interactive.container.querySelector('ruby')).toHaveAttribute('tabindex', '0');

    const nonInteractive = render(
      <p>{renderFuriganaNodes('{山|やま}', { mode: 'hover', interactiveHover: false })}</p>,
    );
    expect(nonInteractive.container.querySelector('ruby')).not.toHaveAttribute('tabindex');
  });

  it('strips ruby elements in off mode and for plain text', () => {
    const offView = render(<p>{renderFuriganaNodes('{山|やま}と{川|かわ}', { mode: 'off' })}</p>);
    expect(offView.container.querySelectorAll('ruby')).toHaveLength(0);
    expect(offView.container.textContent).toBe('山と川');

    const plainView = render(<p>{renderFuriganaNodes('こんにちは')}</p>);
    expect(plainView.container.querySelectorAll('ruby')).toHaveLength(0);
    expect(plainView.container.textContent).toBe('こんにちは');
  });
});
