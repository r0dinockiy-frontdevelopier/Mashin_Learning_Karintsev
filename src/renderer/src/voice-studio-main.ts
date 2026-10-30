import { mount } from 'svelte'
import VoiceStudio from './VoiceStudio.svelte'
import './assets/main.css'

mount(VoiceStudio, { target: document.getElementById('app')! })
