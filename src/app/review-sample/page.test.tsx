import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ReviewSamplePage from './page'

describe('release review practice sample', () => {
  const page = renderToStaticMarkup(<ReviewSamplePage />)

  it('shows the release rule and both comparable reports before asking for a verdict', () => {
    expect(page.match(/19 of 20 tests passed/g)).toHaveLength(2)
    expect(page).toContain('Critical refund test: Passed')
    expect(page).toContain('Critical refund test: Failed')
    expect(page).toContain('hold if the candidate fails a critical test')
    expect(page.indexOf('The failed test: refund window')).toBeLessThan(page.indexOf('What would you decide?'))
  })

  it('starts without a selected verdict and does not expose any submit form', () => {
    expect(page).toContain('Fictional data')
    expect(page.match(/aria-pressed="false"/g)).toHaveLength(2)
    expect(page).not.toContain('The release rule calls for Hold.')
    expect(page).not.toContain('<form')
  })
})
