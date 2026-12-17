import * as React from 'react'
import Paper from '@mui/material/Paper'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { alpha } from '@mui/material/styles'
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined'
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined'
import TuneIcon from '@mui/icons-material/Tune'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'

const COLORS = { running: '#2ee6a6', stopped: '#7a8299', error: '#ff5c7a' }

export default function AccountCard({
    row, status, running, selected, index, __, languageCode,
    onToggleRun, onToggleSelect, onSettings, onPlugins, onLogs, onResources,
}) {
    const hasError = Boolean(status?.hasError)
    const stateKey = hasError ? 'error' : running ? 'running' : 'stopped'
    const accent = COLORS[stateKey]
    const statusLabel = { running: __('statusRunning'), stopped: __('statusStopped'), error: __('statusError') }[stateKey]

    const enabledPlugins = Object.entries(row.plugins ?? {})
        .filter(([, v]) => Boolean(v?.state) && !Boolean(v?.forced))
        .map(([k]) => k)

    const stats = Object.entries(status ?? {}).filter(
        ([key, value]) => !['id', 'hasError'].includes(key) && value > 0
    )

    return (
        <Paper
            className="fade-up"
            style={{ animationDelay: `${Math.min(index, 12) * 45}ms` }}
            elevation={0}
            sx={{
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                borderRadius: 4,
                overflow: 'hidden',
                position: 'relative',
                border: '1px solid',
                borderColor: selected ? 'primary.main' : 'divider',
                background: `linear-gradient(180deg, ${alpha(accent, 0.1)} 0%, transparent 42%), ${alpha('#0e1120', 0.92)}`,
                transition: 'transform .2s, border-color .2s, box-shadow .2s',
                '&:hover': {
                    transform: 'translateY(-3px)',
                    borderColor: alpha(accent, 0.5),
                    boxShadow: `0 14px 40px ${alpha('#000', 0.45)}, 0 0 0 1px ${alpha(accent, 0.15)}`,
                },
            }}
        >
            <Box sx={{ height: 3, background: `linear-gradient(90deg, ${accent}, ${alpha(accent, 0)})` }} />

            {/* الرأس */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 2, pb: 1.5 }}>
                <Box sx={{ position: 'relative' }}>
                    <Box
                        sx={{
                            width: 48, height: 48, borderRadius: 3,
                            display: 'grid', placeItems: 'center',
                            fontWeight: 800, fontSize: '1.25rem', color: accent,
                            background: `linear-gradient(135deg, ${alpha(accent, 0.28)}, ${alpha(accent, 0.08)})`,
                            border: '1px solid', borderColor: alpha(accent, 0.4),
                        }}
                    >
                        {String(row.name ?? '?').charAt(0).toUpperCase()}
                    </Box>
                    <Checkbox
                        size="small"
                        checked={selected}
                        onChange={onToggleSelect}
                        sx={{
                            position: 'absolute', top: -10, insetInlineStart: -10, p: 0.25,
                            bgcolor: 'background.paper', borderRadius: '50%',
                            opacity: selected ? 1 : 0.55, '&:hover': { opacity: 1 },
                        }}
                    />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography fontWeight={800} noWrap sx={{ fontSize: '1.05rem' }}>
                        {row.name}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.9, color: accent }}>
                        <span className={running && !hasError ? 'pulse-dot' : undefined} style={running && !hasError ? undefined : { display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'currentColor' }} />
                        <Typography variant="caption" fontWeight={700} sx={{ color: accent }}>
                            {statusLabel}
                        </Typography>
                    </Box>
                </Box>
                <Stack direction="row" spacing={0.25}>
                    <Tooltip title={__('resources')}>
                        <IconButton size="small" color="inherit" onClick={onResources}>
                            <Inventory2OutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={__('logs')}>
                        <IconButton size="small" color="inherit" onClick={onLogs}>
                            <ArticleOutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <Tooltip title={__('settings')}>
                        <IconButton size="small" color="inherit" onClick={onSettings}>
                            <SettingsOutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                </Stack>
            </Box>

            {/* الإحصائيات */}
            {stats.length > 0 && (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, px: 2, pb: 1.5 }}>
                    {stats.map(([key, value]) => (
                        <Box
                            key={key}
                            sx={{
                                px: 1.25, py: 0.6, borderRadius: 2.5,
                                bgcolor: 'rgba(0,0,0,0.32)', border: '1px solid', borderColor: 'divider',
                            }}
                        >
                            <Typography variant="caption" color="text.secondary" display="block" lineHeight={1.2}>
                                {__(key)}
                            </Typography>
                            <Typography variant="body2" fontWeight={800}>
                                {key === 'attackDailyCount'
                                    ? value
                                    : new Intl.NumberFormat(languageCode, { notation: 'compact' }).format(value)}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            )}

            {/* خانة الإضافات الخاصة بالحساب */}
            <Box
                sx={{
                    mx: 2, mb: 2, p: 1.5, flex: 1,
                    borderRadius: 3,
                    bgcolor: 'rgba(0,0,0,0.28)',
                    border: '1px dashed',
                    borderColor: alpha('#7c8cff', 0.35),
                }}
            >
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                        <ExtensionOutlinedIcon sx={{ fontSize: 18, color: 'primary.light' }} />
                        <Typography variant="subtitle2" color="primary.light">
                            {__('plugins')}
                        </Typography>
                        <Chip size="small" label={enabledPlugins.length} sx={{ height: 20, bgcolor: alpha('#7c8cff', 0.22) }} />
                    </Box>
                    <Button size="small" startIcon={<TuneIcon />} onClick={onPlugins}>
                        {__('manage')}
                    </Button>
                </Box>
                <Stack direction="row" flexWrap="wrap" gap={0.75} useFlexGap sx={{ maxHeight: 96, overflow: 'auto' }}>
                    {enabledPlugins.length ? enabledPlugins.map(key => (
                        <Chip key={key} label={__(key)} size="small" color="primary" variant="outlined" />
                    )) : (
                        <Typography variant="body2" color="text.disabled">
                            {__('pluginsEmpty')}
                        </Typography>
                    )}
                </Stack>
            </Box>

            {/* التشغيل */}
            <Box sx={{ px: 2, pb: 2 }}>
                <Button
                    fullWidth
                    size="large"
                    variant={running ? 'outlined' : 'contained'}
                    color={running ? 'error' : 'success'}
                    startIcon={running ? <StopIcon /> : <PlayArrowIcon />}
                    onClick={onToggleRun}
                >
                    {__(running ? 'stop' : 'start')}
                </Button>
            </Box>
        </Paper>
    )
}
