import assert from 'node:assert/strict';
import test from 'node:test';

import { parse, render } from '../ui/js/markdown.js';

/** Renders without the data-line attributes, which most tests don't care about. */
function html(source, flavor = 'commonmark') {
  return render(source, flavor)
    .replace(/ data-line="\d+"/g, '')
    .trim();
}

/** Runs one table of [name, input, expected] rows through `html`. */
function checkRows(rows, flavor) {
  for (const [name, input, expected] of rows) {
    assert.equal(html(input, flavor), expected, name);
  }
}

// ---------- Inline ----------

test('inline: emphasis, code, escapes and breaks', () => {
  checkRows([
    [
      'mixed',
      'hello *world* and **bold** and `code`',
      '<p>hello <em>world</em> and <strong>bold</strong> and <code>code</code></p>',
    ],
    ['soft break', 'a\nb', '<p>a\nb</p>'],
    ['hard break (spaces)', 'a  \nb', '<p>a<br>\nb</p>'],
    ['hard break (backslash)', 'a\\\nb', '<p>a<br>\nb</p>'],
    ['strong inside em', '***both***', '<p><em><strong>both</strong></em></p>'],
    [
      'intraword underscore is not emphasis',
      'snake_case_word and 2*3*4',
      '<p>snake_case_word and 2<em>3</em>4</p>',
    ],
    ['escaped asterisks', '\\*not em\\*', '<p>*not em*</p>'],
    ['special characters', '1 < 2 & 3', '<p>1 &lt; 2 &amp; 3</p>'],
  ]);
});

test('inline: links and images', () => {
  checkRows([
    [
      'inline link with title',
      '[a](http://x.com "T")',
      '<p><a href="http://x.com" title="T">a</a></p>',
    ],
    ['image alt text', '![alt *x*](a.png)', '<p><img src="a.png" alt="alt x"></p>'],
    [
      'reference link',
      '[a][r]\n\n[r]: /url "title"',
      '<p><a href="/url" title="title">a</a></p>',
    ],
    ['autolink', '<http://a.b/c>', '<p><a href="http://a.b/c">http://a.b/c</a></p>'],
    ['javascript url is dropped', '[x](javascript:alert(1))', '<p><a href="">x</a></p>'],
    ['spaces in angle destination', '[a](</my url>)', '<p><a href="/my%20url">a</a></p>'],
  ]);
});

// ---------- Blocks ----------

test('blocks: headings', () => {
  checkRows([
    [
      'atx',
      '# One\n## Two ##\n###### Six',
      '<h1>One</h1>\n<h2>Two</h2>\n<h6>Six</h6>',
    ],
    ['setext', 'Title\n=====\n\nSub\n---', '<h1>Title</h1>\n<h2>Sub</h2>'],
    ['hashtag is not a heading', '#hashtag', '<p>#hashtag</p>'],
  ]);
});

test('blocks: code', () => {
  checkRows([
    ['fenced', '```\na < b\n```', '<pre><code>a &lt; b\n</code></pre>'],
    ['indented', '    indented\n    code', '<pre><code>indented\ncode\n</code></pre>'],
    ['tilde fence', '~~~\n```\n~~~', '<pre><code>```\n</code></pre>'],
  ]);

  assert.equal(
    html('```js\nconst x = 1;\n```'),
    '<pre><code class="language-js">' +
      '<span class="tok-k">const</span> x = <span class="tok-n">1</span>;\n' +
      '</code></pre>',
  );
});

test('blocks: quotes', () => {
  checkRows([
    ['lazy continuation', '> a\nb', '<blockquote>\n<p>a\nb</p>\n</blockquote>'],
    [
      'nested blocks',
      '> # h\n> text',
      '<blockquote>\n<h1>h</h1>\n<p>text</p>\n</blockquote>',
    ],
  ]);
});

test('blocks: lists', () => {
  checkRows([
    ['tight bullets', '- a\n- b', '<ul>\n<li>a</li>\n<li>b</li>\n</ul>'],
    [
      'ordered with a start number',
      '3. a\n4. b',
      '<ol start="3">\n<li>a</li>\n<li>b</li>\n</ol>',
    ],
    [
      'loose list',
      '- a\n\n- b',
      '<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>',
    ],
    [
      'nested list',
      '- a\n  - b\n  - c\n- d',
      '<ul>\n<li>a\n<ul>\n<li>b</li>\n<li>c</li>\n</ul>\n</li>\n<li>d</li>\n</ul>',
    ],
    ['thematic break, not a list', '* * *', '<hr>'],
    [
      'changing the bullet starts a new list',
      '- a\n* b',
      '<ul>\n<li>a</li>\n</ul>\n<ul>\n<li>b</li>\n</ul>',
    ],
  ]);
});

test('blocks: raw HTML passes through', () => {
  checkRows([
    ['html block', '<div>\n*hi*\n</div>\n\nafter', '<div>\n*hi*\n</div>\n<p>after</p>'],
    ['inline html', 'a <span>b</span>', '<p>a <span>b</span></p>'],
  ]);
});

// ---------- Flavours ----------

test('flavours: tables are enabled per flavour', () => {
  const table = '| a | b |\n|:--|--:|\n| 1 | 2 |';

  assert.match(html(table, 'commonmark'), /^<p>/);

  const withTables = html(table, 'tables');
  assert.match(
    withTables,
    /<th style="text-align:left">a<\/th><th style="text-align:right">b<\/th>/,
  );
  assert.match(
    withTables,
    /<td style="text-align:left">1<\/td><td style="text-align:right">2<\/td>/,
  );

  assert.match(html(`para\n${table}`, 'gfm'), /<p>para<\/p>\n<table>/);
});

test('flavours: GitHub extras', () => {
  assert.equal(html('~~gone~~', 'gfm'), '<p><del>gone</del></p>');
  assert.equal(html('~~gone~~', 'commonmark'), '<p>~~gone~~</p>');

  assert.equal(
    html('- [x] done\n- [ ] todo', 'gfm'),
    '<ul class="contains-task-list">\n' +
      '<li class="task-list-item"><input type="checkbox" data-task-line="0" checked> done</li>\n' +
      '<li class="task-list-item"><input type="checkbox" data-task-line="1"> todo</li>\n' +
      '</ul>',
  );

  assert.equal(
    html('see https://a.com/x. ok', 'gfm'),
    '<p>see <a href="https://a.com/x">https://a.com/x</a>. ok</p>',
  );

  assert.equal(
    html('> [!WARNING]\n> careful', 'gfm'),
    '<div class="alert alert-warning"><p class="alert-title">Warning</p>\n' +
      '<p>careful</p>\n</div>',
  );

  assert.equal(
    html('# Hello, World!\n# Hello, World!', 'gfm'),
    '<h1 id="hello-world">Hello, World!</h1>\n<h1 id="hello-world-1">Hello, World!</h1>',
  );
});

test('flavours: Extended inline markers', () => {
  checkRows([
    [
      'all markers',
      'H~2~O and x^2^ ==hi== ++new++ ~~old~~',
      '<p>H<sub>2</sub>O and x<sup>2</sup> <mark>hi</mark> <ins>new</ins> <del>old</del></p>',
    ],
    ['spaced tildes are literal', 'a ~ b ~ c', '<p>a ~ b ~ c</p>'],
    ['C++ is not an insertion', 'C++ and C++', '<p>C++ and C++</p>'],
    ['emoji', ':tada: :nope:', '<p>🎉 :nope:</p>'],
  ], 'extended');
});

test('flavours: Extended blocks', () => {
  const footnote = html('Text[^1] more[^1].\n\n[^1]: The note.', 'extended');
  assert.match(
    footnote,
    /<sup class="fn-ref"><a href="#fn-1" id="fnref-1">1<\/a><\/sup>/,
  );
  assert.match(footnote, /<li id="fn-1">\n<p>The note\. <a href="#fnref-1" class="fn-back">/);

  assert.equal(
    html('Term\n: Definition', 'extended'),
    '<dl>\n<dt>Term</dt>\n<dd>Definition</dd>\n</dl>',
  );

  assert.match(
    html('HTML is fun\n\n*[HTML]: Hyper Text', 'extended'),
    /<abbr title="Hyper Text">HTML<\/abbr> is fun/,
  );

  assert.match(
    html('[TOC]\n\n# A\n## B', 'extended'),
    /<nav class="toc"><ul>\n<li class="toc-l1"><a href="#a">A<\/a><\/li>\n<li class="toc-l2">/,
  );

  assert.match(html('---\ntitle: x\n---\n\n# Hi', 'extended'), /^<details class="frontmatter">/);
});

// ---------- API ----------

test('top-level blocks carry a data-line attribute', () => {
  const output = render('# a\n\ntext\n\n- x', 'gfm');

  assert.match(output, /<h1 data-line="0" id="a">/);
  assert.match(output, /<p data-line="2">/);
  assert.match(output, /<ul data-line="4">/);
});

test('parse returns the headings', () => {
  const { headings } = parse('# A\n## B *c*', 'gfm');

  assert.deepEqual(
    headings.map((heading) => [heading.level, heading.id]),
    [
      [1, 'a'],
      [2, 'b-c'],
    ],
  );
});

test('hostile input terminates', () => {
  const hostile = [
    '*'.repeat(5000),
    '['.repeat(2000),
    `${'> '.repeat(500)}x`,
    `${'- '.repeat(300)}x`,
    '`'.repeat(3001),
    '<a '.repeat(2000),
    'a*b_'.repeat(2000),
  ];

  for (const source of hostile) {
    render(source, 'extended');
  }
});
