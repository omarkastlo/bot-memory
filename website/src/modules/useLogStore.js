import * as React from 'react'
import { ErrorType, ActionType } from '../types.js'

const MAX_LINES_PER_ACCOUNT = 1500

// السيرفر بيبعت buffer دائري [entries, writeIndex]؛ بنرتّبه من الأقدم للأحدث
function orderBuffer(buffer, writeIdx) {
    const len = buffer.length
    const out = []
    for (let i = 0; i < len; i++) {
        const entry = buffer[(writeIdx + i) % len]
        if (Array.isArray(entry)) out.push(entry)
    }
    return out
}

// بنقارن اللقطة السابقة باللي جاية ونرجّع index أول سطر جديد في اللقطة الجديدة
function firstNewIndex(prev, next) {
    if (!prev.length) return 0
    for (let shift = 0; shift < prev.length; shift++) {
        const overlap = prev.length - shift
        if (overlap > next.length) continue
        let same = true
        for (let i = 0; i < overlap; i++) {
            if (prev[shift + i] !== next[i]) { same = false; break }
        }
        if (same) return overlap
    }
    return 0
}

/**
 * السيرفر بيدعم لوج حساب واحد في المرة (آخر 25 سطر).
 * عشان نعمل لوج "كل الحسابات" بنشترك في حساب بعد التاني ونجمّع اللي بيوصل.
 */
export default function useLogStore(ws, __) {
    const [data, setData] = React.useState({})
    const currentRef = React.useRef(null)
    const lastRawRef = React.useRef({})
    const seqRef = React.useRef(0)
    const translateRef = React.useRef(__)
    translateRef.current = __

    React.useEffect(() => {
        const onMessage = msg => {
            let parsed
            try { parsed = JSON.parse(msg.data.toString()) } catch (e) { return }
            const [err, action, obj] = parsed
            if (Number(action) !== ActionType.GetLogs || Number(err) !== ErrorType.Success) return

            const id = currentRef.current
            if (id === null || !obj || !Array.isArray(obj[0])) return

            const ordered = orderBuffer(obj[0], Number(obj[1]) || 0)
            const raws = ordered.map(entry => JSON.stringify(entry))
            const from = firstNewIndex(lastRawRef.current[id] ?? [], raws)
            lastRawRef.current[id] = raws
            if (from >= ordered.length) return

            const now = Date.now()
            const fresh = ordered.slice(from).map(entry => ({
                seq: ++seqRef.current,
                ts: now,
                level: Number(entry[0]) || 0,
                text: (Array.isArray(entry[1]) ? entry[1] : [entry[1]])
                    .map(part => translateRef.current(part))
                    .join(''),
            }))
            setData(prev => ({
                ...prev,
                [id]: [...(prev[id] ?? []), ...fresh].slice(-MAX_LINES_PER_ACCOUNT),
            }))
        }
        ws.addEventListener('message', onMessage)
        return () => ws.removeEventListener('message', onMessage)
    }, [ws])

    const subscribe = React.useCallback(row => {
        currentRef.current = row.id
        if (ws.readyState === 1) {
            ws.send(JSON.stringify([ErrorType.Success, ActionType.GetLogs, row]))
        }
    }, [ws])

    const unsubscribe = React.useCallback(() => {
        currentRef.current = null
        if (ws.readyState === 1) {
            ws.send(JSON.stringify([ErrorType.Success, ActionType.GetLogs, undefined]))
        }
    }, [ws])

    const clear = React.useCallback(id => {
        setData(prev => {
            if (id === 'all') return {}
            const next = { ...prev }
            delete next[id]
            return next
        })
    }, [])

    return React.useMemo(
        () => ({ data, subscribe, unsubscribe, clear }),
        [data, subscribe, unsubscribe, clear]
    )
}
