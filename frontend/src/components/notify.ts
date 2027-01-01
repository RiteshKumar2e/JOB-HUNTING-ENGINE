/** Connects code outside React, such as the query client, to the toast shown by the shell. */
let show: (text: string) => void = () => {}
export const setNotifier = (fn: typeof show) => { show = fn }
export const notify = (text: string) => show(text)
