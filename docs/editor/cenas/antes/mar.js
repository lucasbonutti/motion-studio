import { paint, ready } from '../../../assets/films.js'
await ready()
export default function render({ ctx, time }) {
  paint('mar', ctx, time, 0)
}
