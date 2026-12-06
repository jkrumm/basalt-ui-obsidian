// The app's own tokens: series colors and extra custom properties. The reader draws no chart and
// defines none, so this stays empty; `basalt-ui tokens:css --extra` writes basalt.tokens.css from it.
// oxlint-disable-next-line import/no-default-export -- basalt-ui reads this file's default export
export default { series: {}, vars: {} } as const
