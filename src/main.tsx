import React from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from 'sonner'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url'
import Workspace from './Workspace'
import './styles/app.css'

// PDF.js worker'ı paketle birlikte gelir: internet bağlantısı gerekmez.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Workspace />
    <Toaster richColors position="top-right" />
  </React.StrictMode>
)
