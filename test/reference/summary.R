library(jsonlite)
x <- c(3.1, 4.7, 4.7, 5.2, 6.9, 8.8, 9.4, 12.6, 4.7, 9.4, 15.3)
y <- c(2.0, 2.9, 3.4, 3.1, 4.4, 5.9, 5.2, 8.1, 3.3, 6.6, 9.0)
w <- c(1, 2, 0.5, 3, 1.2, 0.7, 2.2, 4, 1, 1, 0.3)
line <- function(f, new) {
  s <- summary(f)$coefficients
  ci <- predict(f, data.frame(x = new), interval = "confidence", level = 0.9)
  out <- list(intercept = s[1, 1], slope = s[2, 1], seIntercept = s[1, 2], seSlope = s[2, 2], pIntercept = s[1, 4], pSlope = s[2, 4],
    r2 = summary(f)$r.squared, sigma = summary(f)$sigma, y = ci[1, 1], low = ci[1, 2], high = ci[1, 3])
  out
}
plain <- line(lm(y ~ x), 7)
pr <- predict(lm(y ~ x), data.frame(x = 7), interval = "prediction", level = 0.9)
plain$predLow <- pr[1, 2]; plain$predHigh <- pr[1, 3]
m <- crossprod(matrix(c(1, 2, 0.3, 4, 5.5, 6, 7, 1.1, 9, 2, 3, 1), 4)) 
p <- c(0.04, 0.001, 0.03, 0.2, 0.03)
cat(toJSON(list(x = x, y = y, w = w, mean = mean(x), sd = sd(x), quantiles = lapply(c(0, 0.1, 0.25, 0.5, 0.9, 1), function(q) list(p = q, q = quantile(x, q, names = FALSE))),
  meanCi = as.numeric(t.test(x)$conf.int), sdCi = sd(x) * sqrt((length(x) - 1) / qchisq(c(0.975, 0.025), length(x) - 1)),
  ranks = rank(x), cor = cor(x, y), plain = plain, weighted = line(lm(y ~ x, weights = w), 7),
  matrix = m, inverse = solve(m), p = p, holm = p.adjust(p, "holm"), bonferroni = p.adjust(p, "bonferroni"),
  proportions = apply(expand.grid(x = c(0, 1, 7, 20), n = c(20, 143), level = c(0.9, 0.95)), 1, function(r) {
    wi <- prop.test(r[[1]], r[[2]], conf.level = r[[3]], correct = FALSE)$conf.int; ex <- binom.test(r[[1]], r[[2]], conf.level = r[[3]])$conf.int
    list(x = r[[1]], n = r[[2]], level = r[[3]], wilson = as.numeric(wi), exact = as.numeric(ex)) })), auto_unbox = TRUE, digits = I(17)))
