import {createParser} from './parser.js'

const parse = createParser()
self.onmessage = ({data}) => {
  const spans = parse(data)
  self.postMessage({id: data.id, spans})
}
