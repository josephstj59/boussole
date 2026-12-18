import test from 'node:test';
import assert from 'node:assert/strict';

import {
  convertFormats, htmlToText, htmlToMarkdown, textToHtml, cssToScss, parseXml, formatXml, minifyXml,
} from '../src/lib/converters/formats.js';
import { encodeText, decodeText } from '../src/lib/converters/core.js';
import { CONVERTER_SPEC_BY_ID } from '../src/lib/converters/registry.js';

const run = async (id, content, options = {}) => {
  const spec = CONVERTER_SPEC_BY_ID[id];
  assert.ok(spec, `spec présente : ${id}`);
  const calls = [];
  const result = await convertFormats({
    spec,
    file: { name: 'exemple.' + (spec.from[0].split(':').pop() || 'txt'), size: encodeText(content).length },
    bytes: encodeText(content),
    text: content,
    options,
    progress: (value) => calls.push(value),
  });
  return { result, calls, out: result.outputs[0], text: decodeText(result.outputs[0].bytes) };
};

const SAMPLE_HTML = `<!doctype html>
<html lang="fr"><head><title>Titre caché</title><style>p{color:red}</style><script>alert('xss')</script></head>
<body>
  <h1>Bonjour &amp; bienvenue</h1>
  <p>Un <strong>texte</strong> avec <em>emphase</em>, un <a href="https://example.com/a(b)">lien</a>,
  un <a href="javascript:alert(1)">lien piégé</a> et <a href="data:text/html,<script>">un autre piège</a>.<br>Ligne suivante.</p>
  <ul><li>Un</li><li>Deux<ul><li>Deux A</li></ul></li></ul>
  <ol start="3"><li>Trois</li><li>Quatre</li></ol>
  <blockquote><p>Citation <em>importante</em>.</p></blockquote>
  <pre><code class="language-js">const x = 1 &lt; 2;
console.log(\`ok\`);</code></pre>
  <table><thead><tr><th>Nom</th><th>Âge</th></tr></thead>
  <tbody><tr><td>A|B</td><td>42</td></tr></tbody></table>
  <p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Logo"><img src="javascript:x" alt="Interdit"></p>
  <div hidden>Secret</div>
  <div style="display:none">Caché aussi</div>
</body></html>`;

test('HTML vers TXT : texte lisible, entités décodées, scripts et éléments cachés retirés', () => {
  const out = htmlToText(SAMPLE_HTML);
  assert.match(out, /^Bonjour & bienvenue/);
  assert.match(out, /Un texte avec emphase, un lien, un lien piégé et un autre piège\./);
  assert.match(out, /Ligne suivante\./);
  assert.match(out, /- Un\n- Deux\n  - Deux A/);
  assert.match(out, /3\. Trois\n4\. Quatre/);
  assert.match(out, /Citation importante\./);
  assert.match(out, /const x = 1 < 2;\nconsole\.log\(`ok`\);/);
  assert.match(out, /Nom \| Âge\nA\|B \| 42/);
  assert.match(out, /Logo/);
  assert.doesNotMatch(out, /Interdit|Secret|Caché|alert\(|color:red|Titre caché/);
});

test('HTML vers Markdown : titres, listes, liens sûrs, code, tableau et échappements', () => {
  const out = htmlToMarkdown(SAMPLE_HTML);
  assert.match(out, /^# Bonjour & bienvenue\n/);
  assert.match(out, /\*\*texte\*\*/);
  assert.match(out, /\*emphase\*/);
  assert.match(out, /\[lien\]\(https:\/\/example\.com\/a%28b%29\)/);
  assert.match(out, /lien piégé/);
  assert.match(out, /un autre piège/);
  assert.doesNotMatch(out, /javascript:|data:text\/html|alert\(/);
  assert.match(out, /\\\nLigne suivante\./);
  assert.match(out, /- Un\n- Deux\n  - Deux A/);
  assert.match(out, /3\. Trois\n4\. Quatre/);
  assert.match(out, /> Citation \*importante\*\./);
  assert.match(out, /```js\nconst x = 1 < 2;\nconsole\.log\(`ok`\);\n```/);
  assert.match(out, /\| Nom \| Âge \|\n\| --- \| --- \|\n\| A\\\|B \| 42 \|/);
  assert.match(out, /!\[Logo\]\(data:image\/png;base64,iVBORw0KGgo=\)/);
  assert.doesNotMatch(out, /Interdit|Secret|Caché|color:red|Titre caché/);
});

test('HTML vers Markdown : listes, tableaux, texte brut échappé et contenu mixte', () => {
  assert.equal(htmlToMarkdown('<p># pas un titre</p>'), '\\# pas un titre\n');
  assert.equal(htmlToMarkdown('<p>- pas une liste</p>'), '\\- pas une liste\n');
  assert.equal(htmlToMarkdown('<p>1. pas une liste</p>'), '1\\. pas une liste\n');
  assert.equal(
    htmlToMarkdown('<p>Voir <a href="/doc" title="Le guide">le guide</a> et <code>a ` b</code>.</p>'),
    'Voir [le guide](/doc "Le guide") et ``a ` b``.\n',
  );
  assert.equal(
    htmlToMarkdown('<ul><li><p>Premier</p><p>Suite</p><ul><li>Nid</li></ul></li></ul>'),
    '- Premier Suite\n  - Nid\n',
  );
  assert.equal(htmlToMarkdown('<p><a href="https://exemple.fr/?q=a b">lien</a></p>'), '[lien](https://exemple.fr/?q=a%20b)\n');
  assert.equal(htmlToMarkdown('<h2>Sous-titre</h2><p>Texte</p>'), '## Sous-titre\n\nTexte\n');
  assert.match(htmlToMarkdown('<pre>```js\nalerte()\n```</pre>'), /^````\n```js\nalerte\(\)\n```\n````\n$/);
});

test('TXT vers HTML : échappement, paragraphes, sauts de ligne et document sûr', async () => {
  const source = 'Bonjour <monde>\nLigne 2 & "guillemets"\n\nSecond paragraphe\n<script>alert(1)</script>';
  const html = textToHtml(source, 'Note <test>');
  assert.match(html, /^<!doctype html>\n<html lang="fr">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<title>Note &lt;test&gt;<\/title>/);
  assert.match(html, /<p>Bonjour &lt;monde&gt;<br>Ligne 2 &amp; &quot;guillemets&quot;<\/p>/);
  assert.match(html, /<p>Second paragraphe<br>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/);
  assert.doesNotMatch(html, /<script>/);
  assert.throws(() => textToHtml('   \n  '), /vide/);

  const { result, out, text, calls } = await run('txt-vers-html', source);
  assert.equal(out.name, 'exemple.html');
  assert.equal(out.mime, 'text/html;charset=utf-8');
  assert.match(text, /<h1>exemple<\/h1>/);
  assert.deepEqual(calls, [0.1, 0.8, 1]);
  assert.deepEqual(result.outputs.length, 1);
});

test('CSS vers SCSS : conserve le code, les commentaires et valide la structure', () => {
  const css = `/* En-tête */
body {
  background: url(http://exemple.fr/image.png);
  color: #111;
}
// commentaire SCSS
@media (min-width: 600px) {
  .grille { display: grid; gap: calc(1rem + 2px); }
}`;
  const scss = cssToScss(css);
  assert.match(scss, /\/\* En-tête \*\//);
  assert.match(scss, /url\(http:\/\/exemple\.fr\/image\.png\)/);
  assert.match(scss, /\/\/ commentaire SCSS/);
  assert.match(scss, /\.grille \{ display: grid; gap: calc\(1rem \+ 2px\); \}/);
  assert.ok(scss.endsWith('\n'));
  assert.throws(() => cssToScss('a { color: red;'), /CSS invalide \(ligne 1, colonne 3\) : accolade \{ non fermée/);
  assert.throws(() => cssToScss('a { content: "oops; }'), /chaîne de caractères non fermée/);
  assert.throws(() => cssToScss('a { color: red; }}'), /ligne 1, colonne 18.*fermeture inattendue/);
  assert.throws(() => cssToScss('a { /* non fermé'), /commentaire \/\* … \*\/ non fermé/);
  assert.throws(() => cssToScss('  \n '), /vide/);
});

test('XML : formatage, indentation, déclaration UTF-8 et contenu mixte préservé', () => {
  const xml = `<?xml version="1.0" encoding="ISO-8859-1"?>
<!-- entête --><catalogue xmlns:x="urn:x" version="1.0"><!-- c --><livre id="1"><titre>L’été &amp; l’hiver</titre><description><![CDATA[<b>brut</b> & gardé]]></description><x:meta><x:note> a  <x:br/> b </x:note></x:meta><vide/></livre><livre id='2'><titre>Deuxième</titre><p>Bonjour <b>monde</b> !</p></livre></catalogue>`;
  const formatted = formatXml(xml, { indent: '2' });
  assert.match(formatted, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n/);
  assert.match(formatted, /\n<!-- entête -->\n<catalogue xmlns:x="urn:x" version="1\.0">\n  <!-- c -->\n  <livre id="1">/);
  assert.match(formatted, /\n    <titre>L’été &amp; l’hiver<\/titre>\n/);
  assert.match(formatted, /\n    <description><!\[CDATA\[<b>brut<\/b> & gardé\]\]><\/description>\n/);
  assert.match(formatted, /\n      <x:note> a  <x:br\/> b <\/x:note>\n/);
  assert.match(formatted, /\n    <vide\/>\n/);
  assert.match(formatted, /<livre id='2'>/);
  assert.match(formatted, /<p>Bonjour <b>monde<\/b> !<\/p>/);
  assert.ok(formatted.endsWith('\n'));

  const tabbed = formatXml('<a><b>t</b><c/></a>', { indent: 'tab' });
  assert.equal(tabbed, '<a>\n\t<b>t</b>\n\t<c/>\n</a>\n');
  const four = formatXml('<a><b>t</b></a>', { indent: '4' });
  assert.equal(four, '<a>\n    <b>t</b>\n</a>\n');

  const doctype = formatXml('<!DOCTYPE note [<!ELEMENT note (to)><!ELEMENT to (#PCDATA)>]><note><to>Paul</to></note>');
  assert.match(doctype, /^<!DOCTYPE note \[/);
  assert.match(doctype, /\n<note>\n  <to>Paul<\/to>\n<\/note>\n$/);
});

test('XML : minification sans perte de texte significatif', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- commentaire à retirer -->
<root>
  <item id="1">Texte <b>gras</b> et <i>italique</i>.</item>
  <item id="2"><![CDATA[ a < b ]]></item>
  <vide>   </vide>
  <auto/>
  <inutile><!-- rien --></inutile>
  <?pi cible?>
</root>`;
  const minified = minifyXml(xml);
  assert.equal(minified.startsWith('<?xml version="1.0" encoding="UTF-8"?><root>'), true);
  assert.doesNotMatch(minified, /<!--|-->/);
  assert.doesNotMatch(minified, /<\?pi/);
  assert.doesNotMatch(minified.replace('<vide>   </vide>', ''), />\s+</);
  assert.match(minified, /<item id="1">Texte <b>gras<\/b> et <i>italique<\/i>\.<\/item>/);
  assert.match(minified, /<item id="2"><!\[CDATA\[ a < b \]\]><\/item>/);
  assert.match(minified, /<vide>   <\/vide>/);
  assert.match(minified, /<auto\/>/);
  assert.match(minified, /<inutile\/>/);

  const roundTrip = formatXml(minified);
  assert.match(roundTrip, /Texte <b>gras<\/b> et <i>italique<\/i>\./);
  assert.match(roundTrip, /<!\[CDATA\[ a < b \]\]>/);
});

test('XML : erreurs explicites avec ligne et colonne', () => {
  const cases = [
    ['<a><b></a></b>', /balise fermante <\/a> inattendue.*ligne 1/],
    ['<a x="1" x="2"/>', /attribut « x » en double/],
    ['<a>& mauvais</a>', /ligne 1, colonne 4.*référence d’entité invalide/],
    ['<a/><b/>', /plusieurs éléments racine/],
    ['<a>', /balise <a> non fermée.*ligne 1, colonne 1/],
    ['texte nu', /texte en dehors de l’élément racine/],
    ['<a x=1/>', /doit être entre guillemets/],
    ['<a>', /balise <a> non fermée/],
    ['<a><!-- x -- y --></a>', /ne peut pas contenir « -- »/],
    ['<a><![CDATA[oups</a>', /CDATA non fermée/],
    ['<a>1</a>\n<a>2</a>', /ligne 2.*plusieurs éléments racine/],
    ['  <?xml version="1.0"?><a/>', /déclaration XML doit être tout au début/],
  ];
  for (const [source, expected] of cases) {
    assert.throws(() => parseXml(source), expected, `erreur attendue pour : ${source}`);
  }
  assert.throws(() => formatXml(''), /vide/);
  assert.throws(() => minifyXml('   '), /vide/);
  assert.throws(() => parseXml('<a>\u0000</a>'), /caractère nul/);
});

test('convertFormats : noms, extensions, MIME et erreurs des six opérations', async () => {
  const html = await run('html-vers-txt', '<h1>Salut</h1><p>Le monde &amp; la suite.</p>');
  assert.equal(html.out.name, 'exemple.txt');
  assert.equal(html.out.ext, 'txt');
  assert.equal(html.out.mime, 'text/plain;charset=utf-8');
  assert.equal(html.text, 'Salut\n\nLe monde & la suite.\n');

  const md = await run('html-vers-markdown', '<h2>Titre</h2><p>Texte</p>');
  assert.equal(md.out.name, 'exemple.md');
  assert.equal(md.out.mime, 'text/markdown;charset=utf-8');
  assert.match(md.text, /^## Titre/);

  const scss = await run('css-vers-scss', 'a { color: red; }');
  assert.equal(scss.out.name, 'exemple.scss');
  assert.match(scss.out.mime, /text\/x-scss/);
  assert.equal(scss.text, 'a { color: red; }\n');

  const formatted = await run('xml-formatter', '<a><b>1</b></a>', { indent: '4' });
  assert.equal(formatted.out.name, 'exemple.xml');
  assert.equal(formatted.out.mime, 'application/xml;charset=utf-8');
  assert.equal(formatted.text, '<a>\n    <b>1</b>\n</a>\n');

  const minified = await run('xml-minifier', '<a>\n  <b>1</b>\n</a>');
  assert.equal(minified.text, '<a><b>1</b></a>');

  await assert.rejects(
    () => convertFormats({
      spec: CONVERTER_SPEC_BY_ID['html-vers-txt'],
      file: { name: 'vide.html', size: 0 }, bytes: new Uint8Array(), text: '', options: {},
    }),
    /vide/,
  );
  await assert.rejects(
    () => convertFormats({ spec: { op: 'inconnu' }, file: { name: 'x.txt' }, bytes: encodeText('x'), text: 'x' }),
    /non prise en charge/,
  );
});
