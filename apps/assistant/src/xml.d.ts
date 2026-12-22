// NOTE: bun-types declares "*.xml" as a parsed XML.Document. Instructions are imported with
// { type: "text" }, which TypeScript cannot see, and the longer "./" and "../" prefixes win the match
declare module "./*.xml" {
  const text: string;
  export default text;
}

declare module "../*.xml" {
  const text: string;
  export default text;
}
