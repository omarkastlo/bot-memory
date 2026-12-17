import * as React from 'react'
import Paper from '@mui/material/Paper'
import Button from '@mui/material/Button'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Chip from '@mui/material/Chip'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import AppBar from '@mui/material/AppBar'
import Toolbar from '@mui/material/Toolbar'
import Container from '@mui/material/Container'
import Grid from '@mui/material/Grid'
import Tabs from '@mui/material/Tabs'
import Tab from '@mui/material/Tab'
import TextField from '@mui/material/TextField'
import InputAdornment from '@mui/material/InputAdornment'
import Snackbar from '@mui/material/Snackbar'
import Alert from '@mui/material/Alert'
import { alpha } from '@mui/material/styles'
import AddIcon from '@mui/icons-material/Add'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import LanguageIcon from '@mui/icons-material/Language'
import LinkIcon from '@mui/icons-material/Link'
import SearchIcon from '@mui/icons-material/Search'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import DashboardIcon from '@mui/icons-material/Dashboard'
import TerminalIcon from '@mui/icons-material/Terminal'
import GroupsIcon from '@mui/icons-material/Groups'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import WifiIcon from '@mui/icons-material/Wifi'
import WifiOffIcon from '@mui/icons-material/WifiOff'

import { ErrorType, ActionType } from '../types.js'
import UserSettings from './userSettings'
import AccountCard from './AccountCard'
import LogsPage from './LogsPage'
import useLogStore from './useLogStore'
import AppModal from '../components/AppModal'
import EmptyState from '../components/EmptyState'
import AccountPluginsDialog from '../components/AccountPluginsDialog'
import settings from '../settings.json'

const BULK_DELAY_MS = 300

function LanguageMenu({ languageCode, setLanguage }) {
    const [anchorEl, setAnchorEl] = React.useState(null)
    const open = Boolean(anchorEl)
    const langs = [
        { code: 'en', label: 'English' },
        { code: 'pl', label: 'Polski' },
        { code: 'de', label: 'Deutsch' },
        { code: 'tr', label: 'Türkçe' },
        { code: 'ar', label: 'العربية' },
        { code: 'cs', label: 'Čeština' },
    ]

    return (
        <>
            <Tooltip title="Language">
                <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    startIcon={<LanguageIcon />}
                    onClick={e => setAnchorEl(e.currentTarget)}
                    sx={{ borderColor: 'divider', color: 'text.secondary' }}
                >
                    {languageCode?.toUpperCase()}
                </Button>
            </Tooltip>
            <Menu anchorEl={anchorEl} open={open} onClose={() => setAnchorEl(null)}>
                {langs.map(({ code, label }) => (
                    <MenuItem
                        key={code}
                        selected={code === languageCode}
                        onClick={() => { setLanguage(code); setAnchorEl(null) }}
                    >
                        {label}
                    </MenuItem>
                ))}
            </Menu>
        </>
    )
}

const assets = JSON.parse(
    await (await fetch(`//${window.location.hostname}:${settings.port ?? window.location.port}/assets.json`)).text()
)

function Resources({ __, openResources: resources, languageCode }) {
    if (!resources) return null

    delete resources['coins']
    delete resources['rubies']

    const nameOverrides = {
        screws: 'component1',
        blackPowder: 'component2',
        saws: 'component3',
        drills: 'component4',
        crowbars: 'component5',
        leatherStrips: 'component6',
        chains: 'component7',
        metalPlates: 'component8',
    }
    for (const key in nameOverrides) {
        const value = resources[key]
        if (value) {
            resources[nameOverrides[key]] = value
            delete resources[key]
        }
    }
    for (const key in resources) {
        if ([undefined, 0, null].includes(resources[key])) {
            delete resources[key]
            continue
        }
        if (Number(resources[key])) {
            const skipOverrides = {
                '1MinSkip': 1, '5MinSkip': 5, '10MinSkip': 10, '30MinSkip': 30,
                '60MinSkip': 1, '5HourSkip': 5, '24HourSkip': 24,
            }
            const mult = skipOverrides[key]
            resources[key] = `${mult ? `${mult}x` : ''}${new Intl.NumberFormat(languageCode, { notation: 'compact' }).format(resources[key])}`
        }
    }
    const capitalizeFirstLetter = o => String(o).charAt(0).toLocaleUpperCase() + String(o).slice(1)

    return (
        <Grid container spacing={1.5}>
            {Object.entries(resources).map(([key, value], i) => {
                const jsonKey = capitalizeFirstLetter(key)
                return (
                    <Grid key={i} size="auto">
                        <Box
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                minWidth: 76,
                                p: 1.5,
                                borderRadius: 2,
                                bgcolor: 'rgba(0,0,0,0.35)',
                                border: '1px solid',
                                borderColor: 'divider',
                                transition: 'all 0.2s',
                                '&:hover': { borderColor: 'primary.main', transform: 'translateY(-2px)' },
                            }}
                        >
                            <Box sx={{ height: 36, width: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <img
                                    alt={__(key)}
                                    onError={e => {
                                        e.currentTarget.outerHTML = `<div style="font-size:0.65rem;text-align:center">${__(key)}</div>`
                                    }}
                                    style={{ maxHeight: '100%', maxWidth: '100%' }}
                                    src={`//${window.location.hostname}:${settings.port ?? window.location.port}/ggeProxyEmpire5/default/assets/${assets[`Collectable_Currency_${jsonKey}`]}.webp`}
                                />
                            </Box>
                            <Typography variant="caption" fontWeight={700} sx={{ mt: 1, color: 'primary.light' }}>
                                {value}
                            </Typography>
                        </Box>
                    </Grid>
                )
            })}
        </Grid>
    )
}

function StatTile({ label, value, color, icon, active, onClick }) {
    return (
        <Paper
            onClick={onClick}
            elevation={0}
            sx={{
                cursor: 'pointer',
                p: 2,
                borderRadius: 3.5,
                display: 'flex',
                alignItems: 'center',
                gap: 1.75,
                border: '1px solid',
                borderColor: active ? alpha(color, 0.65) : 'divider',
                background: `linear-gradient(135deg, ${alpha(color, 0.16)}, transparent 70%), ${alpha('#0e1120', 0.85)}`,
                transition: 'all .2s',
                '&:hover': { borderColor: alpha(color, 0.5), transform: 'translateY(-2px)' },
            }}
        >
            <Box sx={{ width: 44, height: 44, borderRadius: 2.5, display: 'grid', placeItems: 'center', bgcolor: alpha(color, 0.16), color }}>
                {icon}
            </Box>
            <Box>
                <Typography variant="h5" lineHeight={1}>{value}</Typography>
                <Typography variant="caption" color="text.secondary">{label}</Typography>
            </Box>
        </Paper>
    )
}

export default function GGEUserTable({ setLanguage, __, languageCode, rows, usersStatus, ws, channelInfo, plugins }) {
    const emptyUser = {}
    const [page, setPage] = React.useState('accounts')
    const [logsTarget, setLogsTarget] = React.useState('all')
    const [openSettings, setOpenSettings] = React.useState(false)
    const [selectedUser, setSelectedUser] = React.useState(emptyUser)
    const [pluginsRow, setPluginsRow] = React.useState(null)
    const [openResources, setOpenResources] = React.useState(false)
    const [resourceData, setResourceData] = React.useState(null)
    const [selected, setSelected] = React.useState([])
    const [query, setQuery] = React.useState('')
    const [filter, setFilter] = React.useState('all')
    const [confirmStopAll, setConfirmStopAll] = React.useState(false)
    const [toast, setToast] = React.useState({ open: false, severity: 'info', message: '' })
    const [connected, setConnected] = React.useState(ws.readyState === 1)
    const [runMap, setRunMap] = React.useState({})

    const logStore = useLogStore(ws, __)

    React.useEffect(() => {
        const onOpen = () => setConnected(true)
        const onClose = () => setConnected(false)
        ws.addEventListener('open', onOpen)
        ws.addEventListener('close', onClose)
        setConnected(ws.readyState === 1)
        return () => {
            ws.removeEventListener('open', onOpen)
            ws.removeEventListener('close', onClose)
        }
    }, [ws])

    // لما السيرفر يبعت قائمة الحسابات من جديد نرجع لحالته
    React.useEffect(() => { setRunMap({}) }, [rows])

    const isRunning = React.useCallback(row => runMap[row.id] ?? Boolean(row.state), [runMap])

    const setRunning = React.useCallback((row, value) => {
        row.state = value
        ws.send(JSON.stringify([ErrorType.Success, ActionType.SetUser, row]))
        setRunMap(prev => ({ ...prev, [row.id]: value }))
    }, [ws])

    const bulkSet = value => {
        const targets = rows.filter(row => isRunning(row) !== value)
        if (!targets.length) {
            setToast({ open: true, severity: 'info', message: __('bulkNothing') })
            return
        }
        targets.forEach((row, i) => setTimeout(() => setRunning(row, value), i * BULK_DELAY_MS))
        setToast({
            open: true,
            severity: 'success',
            message: __(value ? 'bulkStarted' : 'bulkStopped').replace('{n}', String(targets.length)),
        })
    }

    const openAddAccount = () => {
        setSelectedUser(emptyUser)
        setOpenSettings(true)
    }

    const handleRemove = () => {
        ws.send(JSON.stringify([
            ErrorType.Success,
            ActionType.RemoveUser,
            rows.filter(e => selected.includes(e.id)),
        ]))
        setSelected([])
    }

    const openLogsFor = row => {
        setLogsTarget(row.id)
        setPage('logs')
    }

    const counts = React.useMemo(() => {
        let running = 0
        let errors = 0
        rows.forEach(row => {
            if (isRunning(row)) running++
            if (usersStatus[row.id]?.hasError) errors++
        })
        return { total: rows.length, running, stopped: rows.length - running, errors }
    }, [rows, usersStatus, isRunning])

    const visibleRows = rows.filter(row => {
        const q = query.trim().toLowerCase()
        if (q && !String(row.name).toLowerCase().includes(q)) return false
        if (filter === 'running') return isRunning(row)
        if (filter === 'stopped') return !isRunning(row)
        if (filter === 'error') return Boolean(usersStatus[row.id]?.hasError)
        return true
    })

    const toggleFilter = key => setFilter(prev => (prev === key ? 'all' : key))

    const discordUrl = channelInfo?.[0]
        ? `https://discord.com/oauth2/authorize?client_id=${channelInfo[0]}&permissions=8&response_type=code&redirect_uri=${window.location.protocol === 'https:' ? 'https' : 'http'}%3A%2F%2F${window.location.hostname}%3A${(settings.port ?? window.location.port) !== '' ? (settings.port ?? window.location.port) : window.location.protocol === 'https:' ? '443' : '80'}%2FdiscordAuth&integration_type=0&scope=identify+guilds.join+bot`
        : null

    return (
        <>
            <AppBar
                position="sticky"
                elevation={0}
                sx={{
                    bgcolor: alpha('#0a0d1a', 0.8),
                    backdropFilter: 'blur(16px)',
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                }}
            >
                <Toolbar sx={{ gap: 2, minHeight: { xs: 60, sm: 68 }, flexWrap: 'wrap' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Box
                            component="img"
                            src="/logo192.png"
                            alt=""
                            sx={{ width: 40, height: 40, borderRadius: '12px', boxShadow: `0 6px 20px ${alpha('#7c8cff', 0.45)}` }}
                        />
                        <Box>
                            <Typography variant="h6" fontWeight={800} lineHeight={1.15}>GGE Bot</Typography>
                            <Typography variant="caption" color="text.secondary">{__('controlPanel')}</Typography>
                        </Box>
                    </Box>

                    <Tabs
                        value={page}
                        onChange={(_, v) => setPage(v)}
                        sx={{ flex: 1, minWidth: 0 }}
                        variant="scrollable"
                        scrollButtons={false}
                    >
                        <Tab value="accounts" icon={<DashboardIcon fontSize="small" />} iconPosition="start" label={__('navAccounts')} sx={{ minHeight: 48 }} />
                        <Tab value="logs" icon={<TerminalIcon fontSize="small" />} iconPosition="start" label={__('navLogs')} sx={{ minHeight: 48 }} />
                    </Tabs>

                    <Chip
                        size="small"
                        icon={connected ? <WifiIcon /> : <WifiOffIcon />}
                        label={connected ? __('connected') : __('reconnecting')}
                        color={connected ? 'success' : 'warning'}
                        variant="outlined"
                    />
                    <LanguageMenu languageCode={languageCode} setLanguage={setLanguage} />
                </Toolbar>
            </AppBar>

            <Container maxWidth="xl" className="app-main">
                {page === 'logs' ? (
                    <LogsPage
                        rows={rows}
                        runningOf={isRunning}
                        store={logStore}
                        initialTarget={logsTarget}
                        __={__}
                        languageCode={languageCode}
                    />
                ) : (
                    <>
                        <Grid container spacing={2} sx={{ mb: 2.5 }}>
                            <Grid size={{ xs: 6, md: 3 }}>
                                <StatTile label={__('statTotal')} value={counts.total} color="#7c8cff" icon={<GroupsIcon />} active={filter === 'all'} onClick={() => setFilter('all')} />
                            </Grid>
                            <Grid size={{ xs: 6, md: 3 }}>
                                <StatTile label={__('statusRunning')} value={counts.running} color="#2ee6a6" icon={<CheckCircleOutlineIcon />} active={filter === 'running'} onClick={() => toggleFilter('running')} />
                            </Grid>
                            <Grid size={{ xs: 6, md: 3 }}>
                                <StatTile label={__('statusStopped')} value={counts.stopped} color="#7a8299" icon={<PauseCircleOutlineIcon />} active={filter === 'stopped'} onClick={() => toggleFilter('stopped')} />
                            </Grid>
                            <Grid size={{ xs: 6, md: 3 }}>
                                <StatTile label={__('statusError')} value={counts.errors} color="#ff5c7a" icon={<ErrorOutlineIcon />} active={filter === 'error'} onClick={() => toggleFilter('error')} />
                            </Grid>
                        </Grid>

                        {/* شريط التحكم */}
                        <Paper
                            elevation={0}
                            sx={{
                                p: 1.5, mb: 3, borderRadius: 3.5,
                                display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5,
                                border: '1px solid', borderColor: 'divider',
                                bgcolor: alpha('#0e1120', 0.85),
                            }}
                        >
                            <TextField
                                placeholder={__('searchAccounts')}
                                value={query}
                                onChange={e => setQuery(e.target.value)}
                                sx={{ minWidth: { xs: '100%', sm: 240 } }}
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
                            <Box sx={{ flex: 1 }} />
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                                {discordUrl && (
                                    <Button size="medium" variant="outlined" color="inherit" startIcon={<LinkIcon />} onClick={() => window.open(discordUrl, '_blank')} sx={{ borderColor: 'divider' }}>
                                        {__('linkDiscord')}
                                    </Button>
                                )}
                                {selected.length > 0 && (
                                    <Button size="medium" variant="outlined" color="error" startIcon={<DeleteOutlineIcon />} onClick={handleRemove}>
                                        {__('remove')} ({selected.length})
                                    </Button>
                                )}
                                <Button size="medium" variant="outlined" color="inherit" startIcon={<AddIcon />} onClick={openAddAccount} sx={{ borderColor: 'divider' }}>
                                    {__('addAccount')}
                                </Button>
                                <Button size="medium" variant="outlined" color="error" startIcon={<StopIcon />} disabled={!rows.length} onClick={() => setConfirmStopAll(true)}>
                                    {__('stopAll')}
                                </Button>
                                <Button size="medium" variant="contained" color="success" startIcon={<PlayArrowIcon />} disabled={!rows.length} onClick={() => bulkSet(true)}>
                                    {__('startAll')}
                                </Button>
                            </Stack>
                        </Paper>

                        {rows.length === 0 ? (
                            <Paper elevation={0} sx={{ borderRadius: 3.5, border: '1px solid', borderColor: 'divider' }}>
                                <EmptyState
                                    title={__('noAccountsTitle')}
                                    description={__('noAccountsHint')}
                                    actionLabel={__('addAccount')}
                                    onAction={openAddAccount}
                                />
                            </Paper>
                        ) : visibleRows.length === 0 ? (
                            <Typography color="text.secondary" align="center" sx={{ py: 6 }}>
                                {__('noMatches')}
                            </Typography>
                        ) : (
                            <Grid container spacing={2.5}>
                                {visibleRows.map((row, index) => (
                                    <Grid key={row.id} size={{ xs: 12, md: 6, xl: 4 }}>
                                        <AccountCard
                                            row={row}
                                            index={index}
                                            status={usersStatus[row.id]}
                                            running={isRunning(row)}
                                            selected={selected.includes(row.id)}
                                            __={__}
                                            languageCode={languageCode}
                                            onToggleRun={() => setRunning(row, !isRunning(row))}
                                            onToggleSelect={() => setSelected(prev => (
                                                prev.includes(row.id) ? prev.filter(id => id !== row.id) : [...prev, row.id]
                                            ))}
                                            onSettings={() => { setSelectedUser(row); setOpenSettings(true) }}
                                            onPlugins={() => setPluginsRow(row)}
                                            onLogs={() => openLogsFor(row)}
                                            onResources={() => {
                                                setResourceData(usersStatus[row.id]?.resources)
                                                setOpenResources(true)
                                            }}
                                        />
                                    </Grid>
                                ))}
                            </Grid>
                        )}
                    </>
                )}
            </Container>

            <UserSettings
                ws={ws}
                selectedUser={selectedUser}
                open={openSettings}
                onClose={() => {
                    setOpenSettings(false)
                    setSelectedUser(emptyUser)
                }}
                plugins={plugins}
                channels={channelInfo[1]}
                __={__}
            />

            <AccountPluginsDialog
                open={Boolean(pluginsRow)}
                row={pluginsRow}
                plugins={plugins}
                channels={channelInfo[1]}
                ws={ws}
                __={__}
                onClose={() => setPluginsRow(null)}
            />

            <AppModal
                open={openResources}
                onClose={() => {
                    setOpenResources(false)
                    setResourceData(null)
                }}
                title={__('resources')}
                maxWidth="lg"
            >
                <Resources __={__} openResources={resourceData} languageCode={languageCode} />
            </AppModal>

            <AppModal
                open={confirmStopAll}
                onClose={() => setConfirmStopAll(false)}
                title={__('stopAllTitle')}
                maxWidth="xs"
                actions={
                    <>
                        <Button color="inherit" onClick={() => setConfirmStopAll(false)}>{__('cancel')}</Button>
                        <Button
                            variant="contained"
                            color="error"
                            startIcon={<StopIcon />}
                            onClick={() => { setConfirmStopAll(false); bulkSet(false) }}
                        >
                            {__('stopAll')}
                        </Button>
                    </>
                }
            >
                <Typography color="text.secondary">
                    {__('stopAllText').replace('{n}', String(counts.running))}
                </Typography>
            </AppModal>

            <Snackbar
                open={toast.open}
                autoHideDuration={3500}
                onClose={() => setToast(t => ({ ...t, open: false }))}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
            >
                <Alert
                    severity={toast.severity}
                    variant="filled"
                    onClose={() => setToast(t => ({ ...t, open: false }))}
                    sx={{ width: '100%' }}
                >
                    {toast.message}
                </Alert>
            </Snackbar>
        </>
    )
}
