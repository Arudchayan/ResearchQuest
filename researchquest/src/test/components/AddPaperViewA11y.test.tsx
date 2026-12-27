import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AddPaperView } from '../../components/entities/AddPaperView'
import type { CrossrefPaper } from '../../types/database'
import { useAppStore } from '../../store/appStore'
import { TooltipProvider } from '../../components/ui/tooltip'

describe('AddPaperView Accessibility', () => {
  const mockOnAdd = vi.fn()
  const mockSearchByDOI = vi.fn()
  const mockSearchByQuery = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    useAppStore.setState({ selectedPaper: null })
  })

  it('should have role="alert" for DOI search errors', async () => {
    mockSearchByDOI.mockResolvedValue(null)
    render(
      <TooltipProvider delayDuration={0}>
        <AddPaperView
          onAdd={mockOnAdd}
          searchByDOI={mockSearchByDOI}
          searchByQuery={mockSearchByQuery}
        />
      </TooltipProvider>
    )

    const doiInput = screen.getByLabelText("DOI or arXiv link")
    await userEvent.type(doiInput, '10.1234/notfound')

    const searchButton = screen.getByRole('button', { name: "Look up" })
    await userEvent.click(searchButton)

    // Expect an alert role to contain the error message
    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert).toHaveTextContent(/paper not found/i)
    })
  })

  it('should have role="status" for success messages', async () => {
    mockSearchByDOI.mockResolvedValue({
      title: 'Success Paper',
      authors: ['Author'],
      doi: '10.1234/success',
      sourceUrl: 'http://example.com',
      abstract: 'Abstract',
      publicationDate: '2023'
    })

    mockOnAdd.mockResolvedValue({ id: 'new-id', title: 'Success Paper' })

    render(
      <TooltipProvider delayDuration={0}>
        <AddPaperView
          onAdd={mockOnAdd}
          searchByDOI={mockSearchByDOI}
          searchByQuery={mockSearchByQuery}
        />
      </TooltipProvider>
    )

    const doiInput = screen.getByLabelText("DOI or arXiv link")
    await userEvent.type(doiInput, '10.1234/success')

    const searchButton = screen.getByRole('button', { name: "Look up" })
    await userEvent.click(searchButton)

    await waitFor(() => {
      expect(screen.getByText('Success Paper')).toBeInTheDocument()
    })

    const addButton = screen.getByRole('button', { name: "Add to library" })
    await userEvent.click(addButton)

    // Expect a status role to contain the success message
    await waitFor(() => {
      expect(screen.getByText("Paper added")).toHaveAttribute('role', 'status')
    })
  })

  it('says that the title is required, and what is wrong when it is missing', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <AddPaperView
          onAdd={mockOnAdd}
          searchByDOI={mockSearchByDOI}
          searchByQuery={mockSearchByQuery}
        />
      </TooltipProvider>
    )

    await userEvent.click(screen.getByRole('tab', { name: 'By hand' }))
    const title = screen.getByRole('textbox', { name: 'Title' })
    expect(title).toBeRequired()
    await userEvent.click(screen.getByRole('button', { name: 'Add paper' }))
    expect(title).toHaveFocus()
    expect(title).toHaveAccessibleDescription('Title is required')
  })
})
