using CuentasClaras.Domain.Common;

namespace CuentasClaras.Domain.Tickets;

/// <summary>El redondeo de los céntimos de una línea (shared/tickets/ticketArithmetic.ts).</summary>
public static class TicketArithmetic
{
    /// <summary>
    /// roundRatio: división entera con las mitades lejos de cero, también en devoluciones. Lanza si un
    /// operando no es un entero seguro de JavaScript (|x| ≤ 2^53 − 1) o el divisor no es positivo. Se
    /// calcula en doble, como TypeScript, para dar lo mismo también cerca de 2^53.
    /// </summary>
    public static long RoundRatio(double numerator, double denominator)
    {
        if (!JsNumber.IsSafeInteger(numerator) || !JsNumber.IsSafeInteger(denominator) || denominator <= 0)
            throw new TicketCalculationException();
        return (long)(Math.Sign(numerator) * Math.Floor((Math.Abs(numerator) + Math.Floor(denominator / 2)) / denominator));
    }
}
