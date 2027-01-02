import { React, render, screen } from '../../../../../../libs/testHelper';

import Comment from './Comment.jsx';

describe('Comment', () => {
  it('renders an author and comment with proper css classes', () => {
    const { container } = render(<Comment author="Frank" text="Hi!" />);

    const author = container.querySelector('h2.js-comment-author');
    expect(author).toBeInTheDocument();
    const text = container.querySelector('.js-comment-text');
    expect(text).toBeInTheDocument();
  });

  it('shows the author', () => {
    render(<Comment author="Frank" text="Hi!" />);

    const author = screen.getByText('Frank');
    expect(author).toHaveClass('js-comment-author');
  });

  it('shows the comment text in markdown', () => {
    const { container } = render(<Comment author="Frank" text="Hi!" />);

    // The text is rendered from markdown via dangerouslySetInnerHTML
    // Using querySelector since the content is HTML from markdown
    const comment = container.querySelector('.js-comment-text');
    expect(comment).toBeInTheDocument();
    expect(comment).toHaveTextContent('Hi!');
  });

  it('sanitizes script tags and javascript links while keeping safe markup', () => {
    const scheme = 'javascript';
    const text = `Hello **world** <script>alert(1)</script> [click](${scheme}:alert(1))`;
    const { container } = render(<Comment author="Frank" text={text} />);

    const comment = container.querySelector('.js-comment-text');
    expect(comment.querySelector('script')).toBeNull();
    expect(comment.innerHTML).not.toContain(`${scheme}:`);
    expect(comment.querySelector('strong')).toHaveTextContent('world');
  });
});
