import { useEffect, useRef } from 'react'
import type { UiMessage } from '../types/ui'
import MessageItem from './MessageItem'

export default function MessageList({ messages }: { messages: UiMessage[] }) {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [messages])

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-6 py-6">
      {messages.map((message) => (
        <MessageItem key={message.id} message={message} />
      ))}
      <div ref={endRef} />
    </div>
  )
}
