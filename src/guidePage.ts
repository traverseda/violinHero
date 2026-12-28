// The printable note guide page. The string length is in the URL (?len=),
// so a printed sheet's settings can be reproduced.

import { guideSvg } from './guide.ts'
import { STRING_LENGTH_MM } from './violin.ts'

const input = document.getElementById('len') as HTMLInputElement
const sheet = document.getElementById('sheet')!

function length() {
  const v = Number(input.value)
  return v >= 200 && v <= 360 ? v : STRING_LENGTH_MM
}

function render() {
  sheet.innerHTML = guideSvg(length())
  const q = new URLSearchParams(location.search)
  if (length() === STRING_LENGTH_MM) q.delete('len')
  else q.set('len', String(length()))
  history.replaceState(null, '', q.size ? '?' + q : location.pathname)
}

input.value = new URLSearchParams(location.search).get('len') ?? String(STRING_LENGTH_MM)
input.addEventListener('input', render)
document.getElementById('print')!.onclick = () => print()
render()
