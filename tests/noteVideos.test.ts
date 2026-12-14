import test from 'node:test';
import assert from 'node:assert/strict';
import { noteVideo, parseNoteVideos, safeNoteUrl } from '../src/lib/noteVideos';

test('YouTube standard, share, shorts and iframe URLs normalize with safe start times', () => {
  for (const url of ['https://youtu.be/i0xfrMsh_bU?t=1m30s', 'https://www.youtube.com/watch?v=i0xfrMsh_bU&t=90', 'https://m.youtube.com/shorts/i0xfrMsh_bU?start=90', 'https://www.youtube-nocookie.com/embed/i0xfrMsh_bU?start=90']) {
    assert.equal(noteVideo(url)?.embedUrl, 'https://www.youtube.com/embed/i0xfrMsh_bU?playsinline=1&start=90');
  }
});
test('Vimeo preserves the unlisted video hash', () => {
  assert.equal(noteVideo('https://vimeo.com/123456789/abcdef1234')?.embedUrl, 'https://player.vimeo.com/video/123456789?h=abcdef1234');
  assert.equal(noteVideo('https://player.vimeo.com/video/123456789?h=abcdef1234')?.url, 'https://vimeo.com/123456789/abcdef1234');
});
test('untrusted hosts, schemes, credentials, identifiers and ports never become players', () => {
  for (const url of ['https://youtube.com.evil.test/watch?v=i0xfrMsh_bU', 'https://youtube.com@evil.test/watch?v=i0xfrMsh_bU', 'javascript:alert(1)', 'file:///video.mp4', 'https://www.youtube.com:8080/watch?v=i0xfrMsh_bU', 'https://www.youtube.com/watch?v=invalid', 'https://vimeo.com/123?h=bad']) assert.equal(noteVideo(url), null);
  assert.equal(safeNoteUrl('https://user:password@example.com'), null);
});
test('plain links, Markdown and approved iframe sources are parsed without executing HTML', () => {
  const note = 'Avant [Vidéo](https://youtu.be/i0xfrMsh_bU). Après <iframe src="https://www.youtube.com/embed/i0xfrMsh_bU?start=12&amp;autoplay=1" onload="evil()"></iframe>';
  const parts = parseNoteVideos(note);
  assert.equal(parts.filter(part => part.kind === 'video').length, 2);
  assert.equal(parts.filter(part => part.kind === 'text').map(part => part.text).join(''), 'Avant . Après ');
  assert.ok(!JSON.stringify(parts).includes('evil()'));
  assert.ok(!JSON.stringify(parts).includes('autoplay=1'));
});
test('unknown iframe stays inert text and ordinary links remain usable', () => {
  const html = '<iframe src="https://evil.test/player"></iframe>';
  assert.deepEqual(parseNoteVideos(html), [{ kind: 'text', text: html }]);
  assert.deepEqual(parseNoteVideos('Lire https://example.com/recipe.'), [{ kind: 'text', text: 'Lire ' }, { kind: 'link', text: 'https://example.com/recipe', url: 'https://example.com/recipe' }, { kind: 'text', text: '.' }]);
  assert.deepEqual(parseNoteVideos('Texte seul'), [{ kind: 'text', text: 'Texte seul' }]);
});
