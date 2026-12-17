import * as React from 'react'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import AddIcon from '@mui/icons-material/Add'
import PersonOutlineIcon from '@mui/icons-material/PersonOutline'

export default function EmptyState({ title, description, actionLabel, onAction }) {
  return (
    <Box
      sx={{
        py: 8,
        px: 3,
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1.5,
      }}
    >
      <Box
        sx={{
          width: 72,
          height: 72,
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'rgba(107, 127, 245, 0.12)',
          color: 'primary.light',
          mb: 1,
        }}
      >
        <PersonOutlineIcon sx={{ fontSize: 40 }} />
      </Box>
      <Typography variant="h6" fontWeight={600}>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 360 }}>
        {description}
      </Typography>
      {onAction ? (
        <Button variant="contained" startIcon={<AddIcon />} onClick={onAction} sx={{ mt: 2 }}>
          {actionLabel}
        </Button>
      ) : null}
    </Box>
  )
}
