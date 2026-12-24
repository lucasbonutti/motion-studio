import { paint, ready } from '../../assets/films.js'
await ready()
let start, last
function draw() {
  const u = Math.min(1, (performance.now() - start) / 1400)
  paint('juros', last.ctx, last.time, u * u * (3 - 2 * u))
  return u < 1
}
function change() {
  if (draw()) requestAnimationFrame(change)
}
export default function render({ ctx, time }) {
  last = { ctx, time }
  if (start) return void draw()
  start = performance.now()
  change()
}
