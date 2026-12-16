/**
 * TEST-ONLY. One canned reply per kind of structured request the app makes. A request is recognised by
 * the field names of the JSON schema it asks for (`props`); `text` is the last user message.
 */
export interface Handler {
  name: string;
  when: (props: string[]) => boolean;
  reply: (text: string, props: string[]) => unknown;
}
