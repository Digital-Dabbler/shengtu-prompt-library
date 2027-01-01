const paths={plus:'M5 12h14M12 5v14',close:'M6 6l12 12M18 6 6 18',up:'M12 20V4m-7 7 7-7 7 7',down:'M5 9l7 7 7-7',expand:'M14 4h6v6M20 4l-7 7M10 20H4v-6m0 6 7-7',copy:'M9 9h11v12H9zM5 16H3V3h11v2',star:'m12 2 3.1 6.5 7 1-5 5 1.2 7-6.3-3.4-6.3 3.4 1.2-7-5-5 7-1z',history:'M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2',check:'m4 12 5 5L20 6',spark:'M10 3Q10 12 1 13Q10 14 10 23Q11 14 19 13Q11 12 10 3ZM19 1v7m-3.5-3.5h7',edit:'M4 16 17 3l4 4-13 13-5 1zM14 6l4 4',stop:'M6 6h12v12H6z',image:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M15 8h1',back:'M20 12H4m7-7-7 7 7 7',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',book:'M3 5l6-2v16l-6 2zM13 4l5-1 3 16-5 1z'}
paths.inbox='M4 9 2 15v5h20v-5l-2-6M2 15h6l2 2h4l2-2h6M12 2v10m-4-4 4 4 4-4'
paths.share='M12 15V3m-5 5 5-5 5 5M4 12v9h16v-9'
export const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.spark}"/></svg>`
import {quotePath} from '../shared/prompts.mjs'
paths.quote=quotePath
paths.forward='M5 12h14m-6-6 6 6-6 6'
paths.create='M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z M7.5 12h9M12 7.5v9'
paths.browser='M5 3h14a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z M2 8h20M6 5.5h.1M9 5.5h.1M9 17.5l6-6M9.5 11.5H15V17'
export const reference=on=>on?{glyph:'check',label:'已引用到小库'}:{glyph:'quote',label:'引用到小库'}
