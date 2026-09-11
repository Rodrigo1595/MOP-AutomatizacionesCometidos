# Automatización de Confección de Cometidos — MOP

[![CI](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/ci.yml/badge.svg)](https://github.com/Rodrigo1595/MOP-AutomatizacionesCometidos/actions/workflows/ci.yml)

Proyecto APT (Portafolio de Título) para la Dirección de Vialidad del Ministerio de Obras Públicas, Región de Valparaíso. Automatiza la confección de cometidos, hoy ejecutada manualmente a través de sistemas aislados (RRHH, SSD, Firmador) sin API ni integración entre sí.

## Tabla de contenido

- [Visión](#visión)
- [Equipo](#equipo)
- [Arquitectura](#arquitectura)
- [Stack tecnológico](#stack-tecnológico)
- [Servidor](#servidor)
- [Épicas del producto](#épicas-del-producto)
- [Metodología y QA](#metodología-y-qa)
- [Información del proyecto](#información-del-proyecto)

## Visión

La solución orquesta los sistemas RRHH, SSD y Firmador mediante n8n y Playwright sobre el protocolo CDP, desplegada en contenedores Docker, para completar el trámite de forma desatendida —desde el ingreso de datos hasta el cometido firmado—, priorizando software libre y autoalojado sobre soluciones licenciadas.

| | |
|---|---|
| **Grupo objetivo** | Dirección de Vialidad (MOP); funcionarios administrativos; personal en terreno que solicita viáticos |
| **Necesidades** | Reducir la digitación manual; integrar plataformas aisladas; estandarizar y normalizar los datos |
| **Producto/Servicio** | Sistema n8n + Playwright con monitoreo; API y BD contenerizada; chatbot de IA para consultas |
| **Valor** | Elimina carga operativa manual; reduce el error humano; entrega trazabilidad centralizada del estado |

## Equipo

| Rol | Integrante | Responsabilidades |
|---|---|---|
| Líder de Equipo | Rodrigo Amigo Morgado | Infraestructura base (Docker, SO, VPN, contenedor n8n) y liderazgo de la arquitectura |
| Equipo de Desarrollo | Roberto Febre Bahamondes | Automatizaciones RRHH/SSD/Firmador y desarrollo del chatbot de estatus |
| Equipo de Desarrollo | Evelyn López Baeza | Backend con APIs y base de datos propia en contenedor Docker |

## Arquitectura

Toda la solución corre sobre un único servidor Oracle Cloud, en 4 contenedores Docker independientes:

1. **Frontend + Monitor Procesos** — Uploader (HTML5 + Alpine.js), monitor visual vía noVNC, dashboard embebido y chatbot UI. Protegido por autenticación (login) para las 4 pestañas.
2. **Entorno n8n** — orquestación de los flujos de automatización (RRHH, SSD, Firmador) mediante Playwright sobre CDP.
3. **Entorno de Datos** — API REST en Node.js y base de datos PostgreSQL. Incluye la tabla de usuarios, el módulo de autenticación (JWT + bcrypt) y el mantenedor de usuarios.
4. **ChatBot LLM** — Llama 3.2 3B autoalojado vía Ollama, consulta el estado de los cometidos a través de la API del backend.

> El diagrama de arquitectura detallado (versión Canva) se referencia por separado; no se reproduce aquí.

## Stack tecnológico

- **n8n** — motor de automatización de flujos de trabajo de código abierto
- **Playwright** — automatización de navegador sobre el protocolo Chrome DevTools (CDP), usado por la ausencia de APIs oficiales en RRHH/SSD/Firmador
- **Docker** — contenerización de los 4 componentes del sistema
- **Node.js + PostgreSQL** — backend y persistencia de datos
- **Alpine.js + Tailwind CSS** (vía CDN, sin build step) — frontend del Uploader y shell que embebe dashboard y chatbot
- **Ollama + Llama 3.2 3B** — chatbot de estatus autoalojado
- **Looker Studio** — dashboard de KPIs
- **Claude Opus 5** — análisis periódico de vulnerabilidades de seguridad, ejecutado desde la Semana 5 en paralelo con el desarrollo (no solo al cierre del proyecto)

## Servidor

Oracle Cloud Infrastructure — nivel *Always Free*:

| Parámetro | Valor |
|---|---|
| Shape | `VM.Standard.A1.Flex` (Ampere A1) |
| Arquitectura | ARM |
| CPU | 2 OCPU |
| RAM | 12 GB |
| Almacenamiento | 200 GB SSD NVMe |
| Sistema operativo | Ubuntu 24.04 (aarch64) |

## Épicas del producto

| ID | Épica | Prioridad |
|---|---|---|
| EP-01 | Estandarización y Validación de Formularios | Imprescindible |
| EP-02 | Automatización RPA de Sistemas Legacy (RRHH/SSD/Firmador) | Imprescindible |
| EP-03 | Validación Presupuestaria (TD5) | Debería incluirse |
| EP-04 | Backend Centralizado y API REST | Imprescindible |
| EP-05 | KPIs y Chatbot con IA | Debería incluirse |
| EP-06 | Gestión de Excepciones | Imprescindible |
| EP-07 | Dashboard de Gestión | Imprescindible |
| EP-08 | Chatbot Inteligente de Consultas | Imprescindible |

*Priorización por dependencia técnica de la arquitectura e impacto operacional en la Dirección de Vialidad.*

## Metodología y QA

Metodología ágil e iterativa (Kanban), en tres fases del Portafolio de Título:

- **Fase 1 (S1–S4)** — Levantamiento de requerimientos y diseño de la arquitectura técnica.
- **Fase 2 (S5–S16)** — Desarrollo de flujos, backend, autenticación y chatbot. QA y análisis de vulnerabilidades (Claude Opus 5) sobre cada componente, en paralelo con el desarrollo (enfoque *shift-left*).
- **Fase 3 (S17–S18)** — Auditoría final de seguridad, despliegue en Oracle Cloud y cierre documental.

## Información del proyecto

| | |
|---|---|
| Organización | Duoc UC — Escuela de Informática y Telecomunicaciones |
| Sección | 001V |
| Docente | Jorge Alejandro Gómez Flores |
| Patrocinador principal | Dirección de Vialidad, Región de Valparaíso (MOP) |
| Fecha de inicio | 08/2026 |
| Fecha de término | 12/2026 |