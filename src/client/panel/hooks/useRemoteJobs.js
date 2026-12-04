/**
 * 远程图库下载/安装任务轮询 Hook（修复 B9 轮询抖动）：
 * - setInterval 仅依赖布尔值 `hasRunningJobs`，不会在每次进度刷新时销毁重建定时器；
 * - 按 jobId 记录 inFlightRef，防止慢请求下并发重入轮询；
 * - 卸载时自动停止定时器并丢弃过期异步回调，防止已卸载组件 setState。
 */
import React from 'react'

export function useRemoteJobs({ apiPost, onJobDone, onNotice, pollIntervalMs = 1200 }) {
  const [remoteJobs, setRemoteJobs] = React.useState({})
  const hasRunningJobs = Object.keys(remoteJobs).length > 0

  const jobsRef = React.useRef(remoteJobs)
  jobsRef.current = remoteJobs
  const inFlightRef = React.useRef(null)
  if (!inFlightRef.current) inFlightRef.current = new Set()
  const mountedRef = React.useRef(true)
  const callbacksRef = React.useRef({ apiPost, onJobDone, onNotice })
  callbacksRef.current = { apiPost, onJobDone, onNotice }

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const trackJob = (job) => {
    if (!job || !job.id) return
    setRemoteJobs((cur) => ({ ...cur, [job.id]: job }))
  }

  const pollRemoteJob = async (jobId) => {
    if (!mountedRef.current || inFlightRef.current.has(jobId)) return
    inFlightRef.current.add(jobId)
    try {
      const res = await callbacksRef.current.apiPost({ op: 'remoteJobStatus', jobId })
      if (!mountedRef.current) return
      if (!res || !res.ok) {
        setRemoteJobs((cur) => {
          if (!(jobId in cur)) return cur
          const next = { ...cur }
          delete next[jobId]
          return next
        })
        return
      }
      if (res.state === 'running') {
        setRemoteJobs((cur) => ({ ...cur, [jobId]: res }))
        return
      }
      setRemoteJobs((cur) => {
        if (!(jobId in cur)) return cur
        const next = { ...cur }
        delete next[jobId]
        return next
      })
      if (typeof callbacksRef.current.onNotice === 'function') {
        callbacksRef.current.onNotice(res.message || (res.state === 'error' ? '下载失败' : '远程图库已就绪'))
      }
      if (res.state !== 'error' && typeof callbacksRef.current.onJobDone === 'function') {
        await callbacksRef.current.onJobDone(res)
      }
    } catch (e) {
      /* 下一轮轮询再试 */
    } finally {
      inFlightRef.current.delete(jobId)
    }
  }

  React.useEffect(() => {
    if (!hasRunningJobs) return
    const timer = setInterval(() => {
      if (!mountedRef.current) return
      for (const id of Object.keys(jobsRef.current)) {
        pollRemoteJob(id)
      }
    }, pollIntervalMs)
    return () => clearInterval(timer)
  }, [hasRunningJobs, pollIntervalMs])

  const jobFor = (pid) => Object.values(remoteJobs).find((j) => j.packId === pid && j.state === 'running')

  return { remoteJobs, hasRunningJobs, trackJob, pollRemoteJob, jobFor }
}
