import * as React from 'react'
import Paper from '@mui/material/Paper'
import Box from '@mui/material/Box'
import Grid from '@mui/material/Grid'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Switch from '@mui/material/Switch'
import FormControlLabel from '@mui/material/FormControlLabel'
import TextField from '@mui/material/TextField'
import InputAdornment from '@mui/material/InputAdornment'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import { alpha } from '@mui/material/styles'
import SearchIcon from '@mui/icons-material/Search'
import DownloadIcon from '@mui/icons-material/Download'
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep'
import TerminalIcon from '@mui/icons-material/Terminal'
import GroupsIcon from '@mui/icons-material/Groups'
import { LogLevel } from '../types.js'

const CYCLE_MS = 1800
const MAX_RENDERED = 800
const PALETTE = ['#7c8cff', '#22d3ee', '#2ee6a6', '#ffb84d', '#ff7ab6', '#b79cff', '#6ee7b7', '#fca5a5']
const LEVEL_COLORS = {
    [LogLevel.Info]: '#7eb8ff',
    [LogLevel.Warn]: '#ffd166',
    [LogLevel.Error]: '#ff6b6b',
}
const LEVEL_NAMES = { [LogLevel.Info]: 'INFO', [LogLevel.Warn]: 'WARN', [LogLevel.Error]: 'ERROR' }

function SourceItem({ active, onClick, color, label, count, icon, running }) {
    return (
        <Box
            onClick={onClick}
            role="button"
            tabIndex={0}
            onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onClick()}
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                px: 1.5,
                py: 1.1,
                minWidth: { xs: 150, md: 0 },
                borderRadius: 2.5,
                cursor: 'pointer',
                border: '1px solid',
                borderColor: active ? alpha(color, 0.55) : 'transparent',
                bgcolor: active ? alpha(color, 0.14) : 'transparent',
                transition: 'all .15s',
                '&:hover': { bgcolor: active ? alpha(color, 0.18) : 'action.hover' },
            }}
        >
            {icon ?? (
                <Box sx={{ color: running ? 'success.main' : 'text.disabled', display: 'flex' }}>
                    <span className={running ? 'pulse-dot' : undefined} style={running ? undefined : { display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />
                </Box>
            )}
            <Typography variant="body2" fontWeight={active ? 700 : 600} noWrap sx={{ flex: 1 }}>
                {label}
            </Typography>
            {count > 0 && (
                <Chip size="small" label={count} sx={{ height: 20, bgcolor: alpha(color, 0.2) }} />
            )}
        </Box>
    )
}

export default function LogsPage({ rows, runningOf, store, initialTarget, __, languageCode }) {
    const [selected, setSelected] = React.useState(initialTarget ?? 'all')
    const [level, setLevel] = React.useState('all')
    const [query, setQuery] = React.useState('')
    const [autoScroll, setAutoScroll] = React.useState(true)
    const terminalRef = React.useRef(null)

    const rowsRef = React.useRef(rows)
    rowsRef.current = rows
    const rowsKey = rows.map(r => r.id).join(',')
    const { subscribe, unsubscribe, clear } = store

    // لو الحساب المختار اتمسح نرجع لـ "الكل"
    React.useEffect(() => {
        if (selected !== 'all' && !rows.some(r => r.id === selected)) setSelected('all')
    }, [rowsKey]) // eslint-disable-line react-hooks/exhaustive-deps

    // الاشتراك في اللوج: حساب واحد مباشرة، أو لفّ على كل الحسابات
    React.useEffect(() => {
        if (!rowsRef.current.length) return undefined

        if (selected !== 'all') {
            const row = rowsRef.current.find(r => r.id === selected)
            if (row) subscribe(row)
            return () => unsubscribe()
        }

        let i = 0
        const tick = () => {
            const list = rowsRef.current
            if (!list.length) return
            subscribe(list[i % list.length])
            i++
        }
        tick()
        const timer = setInterval(tick, CYCLE_MS)
        return () => {
            clearInterval(timer)
            unsubscribe()
        }
    }, [selected, rowsKey, subscribe, unsubscribe])

    const nameOf = React.useCallback(id => rows.find(r => r.id === id)?.name ?? `#${id}`, [rows])
    const colorOf = React.useCallback(id => {
        const idx = rows.findIndex(r => r.id === id)
        return PALETTE[(idx < 0 ? 0 : idx) % PALETTE.length]
    }, [rows])

    const lines = React.useMemo(() => {
        const source = selected === 'all'
            ? Object.entries(store.data).flatMap(([id, arr]) => arr.map(l => ({ ...l, id: Number(id) })))
            : (store.data[selected] ?? []).map(l => ({ ...l, id: selected }))

        const q = query.trim().toLowerCase()
        return source
            .filter(l => level === 'all' || l.level === level)
            .filter(l => !q || l.text.toLowerCase().includes(q) || nameOf(l.id).toLowerCase().includes(q))
            .sort((a, b) => a.seq - b.seq)
    }, [store.data, selected, level, query, nameOf])

    const visible = lines.slice(-MAX_RENDERED)

    React.useEffect(() => {
        if (autoScroll && terminalRef.current) {
            terminalRef.current.scrollTop = terminalRef.current.scrollHeight
        }
    }, [visible.length, autoScroll, selected])

    const formatTime = ts => new Date(ts).toLocaleTimeString(languageCode || 'en', { hour12: false })

    const handleDownload = () => {
        const text = lines
            .map(l => `[${new Date(l.ts).toISOString()}] [${nameOf(l.id)}] [${LEVEL_NAMES[l.level] ?? 'INFO'}] ${l.text}`)
            .join('\n')
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `gge-logs-${selected === 'all' ? 'all' : nameOf(selected)}-${Date.now()}.txt`
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
    }

    const totalCount = Object.values(store.data).reduce((n, arr) => n + arr.length, 0)

    return (
        <Grid container spacing={2.5} className="fade-up">
            {/* اختيار المصدر */}
            <Grid size={{ xs: 12, md: 3 }}>
                <Paper
                    elevation={0}
                    sx={{ p: 1.25, borderRadius: 3.5, border: '1px solid', borderColor: 'divider', bgcolor: alpha('#0e1120', 0.8) }}
                >
                    <Box
                        sx={{
                            display: 'flex',
                            flexDirection: { xs: 'row', md: 'column' },
                            gap: 0.5,
                            overflowX: { xs: 'auto', md: 'visible' },
                            maxHeight: { md: '68vh' },
                            overflowY: { md: 'auto' },
                        }}
                    >
                        <SourceItem
                            active={selected === 'all'}
                            onClick={() => setSelected('all')}
                            color="#7c8cff"
                            label={__('logsAllAccounts')}
                            count={totalCount}
                            icon={<GroupsIcon fontSize="small" sx={{ color: 'primary.light' }} />}
                        />
                        {rows.map(row => (
                            <SourceItem
                                key={row.id}
                                active={selected === row.id}
                                onClick={() => setSelected(row.id)}
                                color={colorOf(row.id)}
                                label={row.name}
                                count={store.data[row.id]?.length ?? 0}
                                running={runningOf(row)}
                            />
                        ))}
                    </Box>
                </Paper>
            </Grid>

            {/* شاشة اللوج */}
            <Grid size={{ xs: 12, md: 9 }}>
                <Paper
                    elevation={0}
                    sx={{ borderRadius: 3.5, border: '1px solid', borderColor: 'divider', overflow: 'hidden', bgcolor: '#080a14' }}
                >
                    <Box
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 1.5,
                            p: 1.5,
                            borderBottom: '1px solid',
                            borderColor: 'divider',
                            bgcolor: 'rgba(255,255,255,0.02)',
                        }}
                    >
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'success.main' }}>
                            <span className="pulse-dot" />
                            <TerminalIcon fontSize="small" />
                        </Box>
                        <ToggleButtonGroup
                            size="small"
                            exclusive
                            value={level}
                            onChange={(_, v) => v !== null && setLevel(v)}
                        >
                            <ToggleButton value="all">{__('logsLevelAll')}</ToggleButton>
                            <ToggleButton value={LogLevel.Info}>{__('logsLevelInfo')}</ToggleButton>
                            <ToggleButton value={LogLevel.Warn}>{__('logsLevelWarn')}</ToggleButton>
                            <ToggleButton value={LogLevel.Error}>{__('logsLevelError')}</ToggleButton>
                        </ToggleButtonGroup>
                        <TextField
                            placeholder={__('logsSearch')}
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            sx={{ flex: 1, minWidth: 160 }}
                            slotProps={{
                                input: {
                                    startAdornment: (
                                        <InputAdornment position="start">
                                            <SearchIcon fontSize="small" color="action" />
                                        </InputAdornment>
                                    ),
                                },
                            }}
                        />
                        <FormControlLabel
                            control={<Switch size="small" checked={autoScroll} onChange={e => setAutoScroll(e.target.checked)} />}
                            label={<Typography variant="body2">{__('logsAutoScroll')}</Typography>}
                        />
                        <Button size="small" variant="outlined" color="inherit" startIcon={<DownloadIcon />} onClick={handleDownload} disabled={!lines.length}>
                            {__('logsDownload')}
                        </Button>
                        <Button size="small" variant="outlined" color="error" startIcon={<DeleteSweepIcon />} onClick={() => clear(selected)}>
                            {__('logsClear')}
                        </Button>
                    </Box>

                    <Box
                        ref={terminalRef}
                        dir="ltr"
                        sx={{
                            height: { xs: '55vh', md: '62vh' },
                            overflow: 'auto',
                            p: 2,
                            fontFamily: 'ui-monospace, "Cascadia Code", Menlo, Consolas, monospace',
                            fontSize: '0.8rem',
                            lineHeight: 1.75,
                        }}
                    >
                        {visible.length === 0 ? (
                            <Typography color="text.secondary" sx={{ fontFamily: 'inherit' }}>
                                {__('logsEmpty')}
                            </Typography>
                        ) : visible.map(l => (
                            <Box key={`${l.id}-${l.seq}`} sx={{ display: 'flex', gap: 1.25, alignItems: 'baseline', '&:hover': { bgcolor: 'rgba(255,255,255,0.04)' } }}>
                                <Box component="span" sx={{ color: 'text.disabled', flexShrink: 0 }}>
                                    {formatTime(l.ts)}
                                </Box>
                                {selected === 'all' && (
                                    <Box
                                        component="span"
                                        sx={{
                                            flexShrink: 0,
                                            px: 0.75,
                                            borderRadius: 1,
                                            fontWeight: 700,
                                            color: colorOf(l.id),
                                            bgcolor: alpha(colorOf(l.id), 0.14),
                                        }}
                                    >
                                        {nameOf(l.id)}
                                    </Box>
                                )}
                                <Box component="span" dir="auto" sx={{ color: LEVEL_COLORS[l.level] ?? LEVEL_COLORS[LogLevel.Info], whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                    {l.text}
                                </Box>
                            </Box>
                        ))}
                    </Box>

                    <Box sx={{ px: 2, py: 1, borderTop: '1px solid', borderColor: 'divider', display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
                        <Typography variant="caption" color="text.secondary">
                            {__('logsLines').replace('{n}', String(lines.length))}
                        </Typography>
                        {selected === 'all' && (
                            <Typography variant="caption" color="text.secondary">
                                {__('logsAllHint')}
                            </Typography>
                        )}
                    </Box>
                </Paper>
            </Grid>
        </Grid>
    )
}
