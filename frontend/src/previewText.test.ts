// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { previewText } from './previewText'

it('extracts a readable intro from HTML without scripts, styles or image markup', () => {
  expect(previewText('<p>第一段 <strong>简介</strong></p><p>下一段<br>文字 &amp; 内容</p><script>alert(1)</script><style>p{color:red}</style><img src="x">')).toBe('第一段 简介 下一段 文字 & 内容')
})
it('handles escaped feed HTML and keeps ordinary comparisons readable', () => {
  expect(previewText('&lt;p&gt;文章&nbsp;简介&lt;/p&gt;')).toBe('文章 简介')
  expect(previewText('&amp;lt;p&amp;gt;简介&amp;lt;/p&amp;gt;')).toBe('简介')
  expect(previewText('a < b & c > d')).toBe('a < b & c > d')
})
it('limits the intro without splitting Unicode characters', () => {
  expect(previewText('<p>鸽子🐦你好</p>', 3)).toBe('鸽子🐦…')
  expect(previewText('<img src="x"><style>hidden</style>')).toBe('')
  expect(previewText(undefined)).toBe('')
})
